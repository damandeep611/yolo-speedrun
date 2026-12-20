# Week 6: Performance across layers

## Mission

Take a slow product catalog API and its frontend, and make them fast, proving every improvement with numbers. Cover each layer a request passes through: the browser, HTTP caching, the app, Redis and the database.

The junior approach to performance is adding a cache or `useMemo` wherever things feel slow. The senior approach is: set a target, measure, find the one real bottleneck, fix it, measure again, and stop when the target is met.

## What you'll have at the end

- `catalog/`: a product catalog API with Redis caching, a rate limiter, and correct HTTP caching
- `catalog-web/`: a React storefront, measured and optimized
- `PERF.md`: a performance report with targets, baseline, each change, and before-and-after numbers and flame graphs
- `k6/`: repeatable load test scripts
- The ability to explain each concept below in 60-90 seconds

## Setup

- Reuse Week 3's store database (5M orders, 10,000 products), or seed a fresh one
- Redis in Docker: `redis:7-alpine` added to your Compose file
- k6 for load testing (it runs from Docker too: `grafana/k6`)
- `ioredis`, Fastify, `rollup-plugin-visualizer` for the frontend bundle
- Chrome DevTools: Performance panel, Memory panel, Lighthouse, and the React DevTools Profiler

**Build the slow version first.** Write a deliberately naive catalog API: `GET /products` (with category filter and sort), `GET /products/:id` with "customers also bought" (an expensive query over order items), and `GET /categories/:id/top-sellers`. No caching, no indexes beyond primary keys, unbounded result sizes. This is your baseline.

## How the week flows

```
1 Measure first (targets, k6, percentiles)
        │
        ├─► 2 Profile Node (CPU flame graphs, memory leaks)
        ├─► 3 Cache with Redis ─► 4 Cache stampedes
        ├─► 5 Rate limiting
        └─► 6 HTTP caching and the CDN layer
                      7 Precompute: materialized views (stretch)
                      8 ElastiCache on AWS (stretch)
Frontend side: after 1, measure the storefront the same way.
Go back to 1 after every change: re-measure.
```

**Core:** 1-6 and the frontend side. **Stretch:** 7 and 8.

---

## 1. Measure first (core, start here)

**Understand:** "fast" means nothing without a target and a measurement. Averages hide the users having a bad time; percentiles show them.

**Build:**

- Write targets in `PERF.md` first, for example: `GET /products/:id` p95 under 100 ms at 200 requests per second, with error rate under 0.1%
- `k6/products.js`: a realistic mix of requests (mostly product pages, some lists, a few heavy endpoints), with a ramp-up stage and `thresholds` that fail the run if targets are missed
- Run the baseline and record throughput, p50, p95, p99 and error rate
- Push load until it breaks, and find the point where latency starts climbing sharply (the knee)
- Note your test conditions (machine, data size, warm or cold caches), since numbers mean nothing without them

**Junior trap:** test with one `curl` and a stopwatch, look at averages, test against an empty database, or optimize before measuring.

**Why it bites:** a 50 ms average can hide a p99 of 3 seconds, which for a busy site is thousands of people a day. Empty databases make everything fast. Unmeasured optimizations often make nothing faster and the code harder.

**Senior way:** targets first, realistic data and traffic mix, percentiles, repeatable scripts, and one change at a time between measurements.

**Shortcut is fine when:** internal tools with ten users rarely need load tests. Be proportionate.

**Reps:** write a new k6 script for another endpoint from scratch.

## 2. Profile Node (core)

**Understand:** a profiler shows where time actually goes. A flame graph is a picture of that: width is time spent, and the widest bars are where to look.

**Build:**

- Run the API with `node --cpu-prof` during a k6 run, open the `.cpuprofile` in Chrome DevTools, and find the widest bar. Typical culprits: JSON serialization of huge responses, sorting or filtering in JavaScript, a sync call, a slow regular expression.
- Fix the top one, re-run k6, and compare.
- **Memory leak:** add a module-level `Map` that caches every product response forever, keyed by full URL including query strings. Run k6 for 5 minutes and watch memory climb. Take two heap snapshots (with `node --inspect` and the Memory panel) a minute apart, compare them, and find what's growing. Fix it with a bounded LRU and a TTL.

**Junior trap:** guess where the time goes ("it must be the database"), or add more servers.

**Why it bites:** guesses are usually wrong, and more servers multiply the cost of an inefficiency instead of removing it. Leaks look fine for hours, then crash in production at 3 a.m.

**Senior way:** profile under realistic load, fix the biggest thing, re-measure. Watch memory over time, not just at one point.

**Break it:** find a real slowness you didn't plant. There almost always is one.

## 3. Cache with Redis (core)

**Understand:** a cache keeps a copy of expensive results somewhere faster. The hard parts are deciding what to cache, for how long, and how the copy gets updated when the truth changes.

**Build:**

- Cache-aside for `GET /products/:id` and "customers also bought": check Redis, on a miss compute and store with a TTL
- Key design with a version prefix (`v1:product:123`) so you can invalidate everything by bumping the version
- Invalidation on write: when a product's price changes (`PATCH /products/:id`), delete or update its cache entry
- Measure hit rate (count hits and misses), latency and database load before and after
- Decide what not to cache, and record it

**Junior trap:** cache everything with no TTL, forget invalidation, or cache per-user data under shared keys.

**Why it bites:** users see stale prices, and stale prices on a store are a legal and support problem. Without TTLs, Redis fills up. A shared key for per-user data shows one user's cart to another.

**Senior way:** cache what's expensive and read often, set TTLs that match how stale the data may be, invalidate on writes, measure hit rates, and treat the cache as disposable: the app must work, slower, if Redis is down.

**Shortcut is fine when:** a good index or a better query often removes the need for a cache entirely. Check the query plan (Week 3) before adding Redis.

**Break it:** stop Redis during a load test. The app should keep working, slower, with errors logged, not crash. Then change a price and confirm no one sees the old one after your invalidation.

## 4. Cache stampedes (core)

**Understand:** when a popular cache entry expires, hundreds of requests miss at the same moment and all hit the database together. That's a stampede (or thundering herd), and it can take a database down at exactly the busiest moment.

**Build:**

- Reproduce it: a 10-second TTL on top-sellers, k6 at high load, and watch database queries spike every 10 seconds
- Fix it in layers, measuring each:
    - **request coalescing** in-process: concurrent misses for the same key share one promise
    - **a Redis lock** (`SET key value NX PX 5000`) so only one instance recomputes while others serve the old value or wait briefly
    - **TTL jitter** so entries don't expire together
    - **stale-while-revalidate:** keep serving the old value while one request refreshes it in the background

**Junior trap:** longer TTLs, or never expiring anything.

**Why it bites:** that only delays the stampede and makes data staler.

**Senior way:** combine coalescing, short locks and serving stale data while refreshing.

**Reps:** write the request-coalescing function again from a blank file.

## 5. Rate limiting (core)

**Understand:** rate limits protect your service from abuse, bugs in clients, and one customer starving everyone else. The algorithm decides how bursts are treated.

**Build** in Redis, shared across API instances:

- a **fixed window** counter (simplest; note the burst at window edges)
- a **sliding window** counter
- a **token bucket** in a Lua script (so the read-and-update is atomic in Redis)
- respond with `429`, a `Retry-After` header, and remaining-quota headers
- different limits per route (login much stricter than product pages) and per identity (API key or user, then IP as a fallback)
- run two API instances and prove the limit holds across both

**Junior trap:** an in-memory counter per process, limiting only by IP, or a read-then-write in two Redis calls.

**Why it bites:** with several instances, each process lets the full limit through. Whole offices and mobile carriers share one IP. Two separate Redis calls race under load, exactly like Week 2's last seat.

**Senior way:** a shared store, atomic operations, limits per identity, clear headers so clients can back off politely.

**Break it:** fire 1,000 requests at login across two instances and count how many get through with the in-memory version vs the Redis version.

**Read real code:** read how `rate-limiter-flexible` or `@fastify/rate-limit` implements its Redis store. Find the atomic operation.

## 6. HTTP caching and the CDN layer (core)

**Understand:** the fastest request is the one that never reaches your server. HTTP caching headers tell browsers and CDNs what they may keep and for how long.

**Build:**

- `Cache-Control` per response type:
    - product pages: `public, max-age=60, stale-while-revalidate=300`
    - hashed frontend assets: `public, max-age=31536000, immutable`
    - anything per user: `private, no-store`
- `ETag` and `If-None-Match` on product responses, returning `304 Not Modified` when unchanged
- nginx in front as a small CDN (`proxy_cache`), and measure how many requests reach Node with and without it
- Explain `Vary`, and set it correctly where responses differ by header

**Junior trap:** no caching headers at all, or `no-cache` everywhere "to be safe," or a long cache on `index.html`.

**Why it bites:** every user downloads everything every time. A long cache on `index.html` traps users on an old version that points at deleted assets.

**Senior way:** long, immutable caching for hashed assets, short caching with revalidation for HTML and APIs, private for anything personal, and `Vary` when content differs by header.

**Break it:** set `Cache-Control: public` on a per-user endpoint, put nginx caching in front, and show one user receiving another's data. Fix it, and add a test.

## 7. Precompute with materialized views (stretch)

Turn "top sellers per category" into a materialized view refreshed every few minutes (`REFRESH MATERIALIZED VIEW CONCURRENTLY`, which needs a unique index). Compare it with Redis caching for the same data. Record when you'd choose each.

## 8. ElastiCache (stretch)

If your budget alert exists: create the smallest ElastiCache (Redis or Valkey) instance, connect from a small EC2 instance in the same VPC (ElastiCache isn't reachable from the internet), and run a short k6 test. Compare latency with local Redis. Delete both the same day and check Billing.

---

## Frontend side (core)

`catalog-web/`: Vite + React storefront with a product grid (thousands of products), product pages and filters.

- **Measure first:** Lighthouse and the Performance panel on a throttled connection and CPU, with numbers recorded in `PERF.md`
- **Bundle:** analyze with `rollup-plugin-visualizer`, remove or replace the biggest dependency you don't need, and split routes with `React.lazy` and `Suspense`
- **React Profiler:** record typing in the search box, find components re-rendering for no reason, and fix the cause (usually state living too high, or new objects passed as props on every render) before reaching for `memo`
- **Memoization only with proof:** every `memo`, `useMemo` or `useCallback` you keep has a before-and-after Profiler number next to it in `PERF.md`
- **Long lists:** virtualize the product grid with TanStack Virtual and compare scrolling and memory
- **Images:** correct sizes, `loading="lazy"` below the fold, explicit width and height so the layout doesn't jump

**Junior trap:** wrapping everything in `useMemo` and `useCallback` "for performance," importing a huge library for one function, rendering 5,000 cards at once.

## Real codebase task

Pick one: `ioredis`, `rate-limiter-flexible`, `@fastify/rate-limit` or `k6` (Go, if you're curious).

1. Find how one feature you used works inside (for `ioredis`: how commands are pipelined; for a rate limiter: the exact Redis commands per request).
2. Find an open issue with a clear reproduction, reproduce it, and write up the cause, as a comment or a pull request.

## Weekly threads

- **Tests:** stampede protection (many concurrent misses cause one database query), the rate limiter across instances, cache invalidation, and the per-user cache leak fix.
- **Numbers:** this whole week. Every change in `PERF.md` with before and after.
- **Decision:** what you chose not to cache, TTL choices, or Redis vs materialized view.

## Done when you can

**Do:**

- [ ] Meet the targets you set on day one, with the k6 run to prove it
- [ ] Show a flame graph before and after a fix
- [ ] Find and fix a memory leak from heap snapshots
- [ ] Show database load staying flat when a hot cache entry expires
- [ ] Prove a rate limit holds across two instances
- [ ] Show the frontend's improvements in Lighthouse and the Profiler

**Explain, out loud:**

- [ ] Why p99 matters more than the average
- [ ] How to read a flame graph
- [ ] Cache-aside, and the two hard problems with caching
- [ ] What a cache stampede is and three ways to prevent one
- [ ] Token bucket vs sliding window rate limiting
- [ ] Which `Cache-Control` headers you'd put on HTML, hashed assets, and a user's profile

## Out of scope this week

Horizontal scaling and load balancers (Week 11-12), queues (Week 9), database replication (Week 12), Next.js-specific performance (Week 8).

## Streams this week

Concept stream ideas, pick 2-3:

- Making a slow API fast, with numbers on screen the whole time
- The cache stampede that takes your database down at the worst moment
- Rate limiting: four algorithms, built and compared
- Stop wrapping everything in `useMemo`: React performance with the Profiler

Teaching approaches you could try: show the k6 graph first and ask chat where the bottleneck is; or draw the request's path through each layer and mark where each kind of cache sits.

Portfolio video candidate: "Making a slow app 20x faster, layer by layer, with proof."

## Interview questions for the tutor to use

- An API endpoint is slow. How do you find out why?
- What are p50, p95 and p99, and which do you put in an SLO?
- How do you keep a cache consistent with the database?
- What's a cache stampede, and how do you prevent one?
- How would you design a rate limiter for an API with many server instances?
- When do `useMemo` and `React.memo` help, and when do they hurt?

## Design question

A store runs a big sale and expects ten times normal traffic on its product pages for two hours. Design how the product pages stay fast and the database survives: what's cached where (CDN, Redis, browser), how prices stay correct when they change mid-sale, and what happens if Redis goes down.