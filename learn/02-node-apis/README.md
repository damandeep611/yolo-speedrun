# Week 2: Node runtime and APIs

## Mission

Build an event-booking API that stays correct when users collide, clients retry, and a frontend depends on its exact shape. Along the way, open up the Node runtime you've been using every day without looking inside.

The junior version of this week is a CRUD API that works when one person clicks slowly. The senior version is the same API, still correct when 50 people click at once, the network drops after a write, and an old frontend is still in the wild.

## What you'll have at the end

- `booking-api/`: a Fastify + TypeScript API on Postgres, designed contract-first with OpenAPI
- `booking-web/`: a React client generated from the same contract
- `scripts/`: a concurrency script (50 people, one seat) and a retry-storm script, both passing
- `DECISIONS.md` with at least one real decision recorded
- The ability to explain each concept below in 60-90 seconds

## Setup

- Node 22 LTS or newer, `tsx`, Docker
- Postgres 17 in Docker: `docker run --name pg-w02 -e POSTGRES_PASSWORD=dev -p 5432:5432 -d postgres:17` (or a small `compose.yaml`; Compose goes deep in Week 4)
- Libraries: `fastify`, `pg` (node-postgres), `zod`, `@stoplight/prism-cli` (mock server), `@redocly/cli` (spec linting), `openapi-typescript` and `openapi-fetch` (typed client), `autocannon` (load)
- SQL this week is written by hand with `pg`. No ORM: you'll judge ORMs in Week 3, once you know what they hide.

## How the week flows

Start with 1 and 2, because they explain what Node is doing under every request. Then follow the arrows:

```
1 Event loop ─► 2 Streams & backpressure
                        │
3 Contract first (OpenAPI) ─► 4 Errors as part of the API ─► 5 The last seat (concurrency) ─► 6 Safe retries (idempotency)
                                                                                                        │
                                                                         7 Changing the API safely ◄────┘   (stretch)
                                                                         8 Graceful shutdown & timeouts     (stretch)
Frontend side: start once 3 exists (it runs against the mock), finish against the real API.
```

**Core:** 1-6 and the frontend side. **Stretch:** 7 and 8. If the week runs long, the tutor trims stretch first.

---

## 1. The event loop (core, start here)

**Understand:** Node runs your JavaScript on one thread. While one piece of code runs, nothing else does: no other request, no timer, no I/O callback. Async I/O is fast because the waiting happens outside that thread.

**Build:** `runtime/loop.ts`, a tiny `node:http` server with three routes:

- `GET /fast` returns immediately
- `GET /block` runs `crypto.pbkdf2Sync` (or a tight loop) for about 500 ms
- `GET /async` does the same hashing with async `crypto.pbkdf2`

Measure event-loop delay with `perf_hooks.monitorEventLoopDelay()` and log it every second. Then hit `/fast` with `autocannon` while a second terminal hammers `/block`, and again with `/async`.

**Junior trap:** sync calls in request handlers (`readFileSync`, `pbkdf2Sync`, `JSON.parse` of a huge payload, a big loop over data), because "it's only a few milliseconds."

**Why it bites:** a 50 ms block per request caps the whole process at about 20 requests per second, for every user, on every route. It shows up as mysterious latency spikes that no single slow query explains.

**Senior way:** keep CPU work off the main thread (async APIs, `worker_threads`, or a job queue), keep payload sizes bounded, and watch event-loop delay as a production metric.

**Shortcut is fine when:** in startup scripts and CLIs, sync calls are simpler and nobody is waiting on them.

**Break it:** compare `/fast` latency (p50 and p99) with and without `/block` traffic. Write down the numbers.

**Reps:** without notes, predict the output order of a snippet mixing `console.log`, `setTimeout(0)`, `setImmediate`, `Promise.resolve().then` and `process.nextTick`, then run it. Do three variations.

## 2. Streams and backpressure (core)

**Understand:** a stream moves data in chunks instead of loading it all at once. Backpressure is the slow side telling the fast side to wait.

**Build:** `GET /bookings/export.csv` that streams every booking as CSV, after seeding 1,000,000 rows with `generate_series` in SQL.

- Version A (junior): `SELECT *` into an array, build one big string, send it.
- Version B (senior): `pg-query-stream` piped through a small `Transform` (row to CSV line) into the response, using `pipeline` from `node:stream/promises`.

Log `process.memoryUsage().rss` before and during each export.

**Junior trap:** load everything into memory, or `pipe()` without error handling.

**Why it bites:** memory grows with data size, and one big export can crash the process for everyone. Bare `pipe()` leaks resources when the client disconnects halfway.

**Senior way:** stream with `pipeline`, which wires up backpressure and cleans up on errors and disconnects.

**Shortcut is fine when:** results are small and bounded (a paginated page of 50 rows). Don't stream everything by reflex.

**Break it:** start a download with `curl ... --limit-rate 50k` and cancel it halfway. Check that the query stops and memory drops in Version B, and see what happens in Version A.

**Read real code:** in Node's own repo, read the docs page for `stream.pipeline` and find what it does when one stream errors. Then compare with what `pipe()` does.

## 3. Contract first (core)

**Understand:** the API is a contract between teams and programs. Designing it before the code means the frontend can start immediately, and the shape follows what consumers need, not what the tables look like.

**Build:** `booking-api/openapi.yaml` (OpenAPI 3.1, written by hand):

- `GET /events` with `limit` and `cursor` query params
- `GET /events/{eventId}`
- `POST /events/{eventId}/bookings`
- `GET /bookings/{bookingId}`
- `POST /bookings/{bookingId}/cancel`
- one shared error schema used by every endpoint (see concept 4)

Lint it with `redocly lint`, serve it with `prism mock`, and generate types with `openapi-typescript`. Then implement it in Fastify on Postgres, validating input with Zod, so the real API matches the mock.

Tables: `events` (id, title, starts_at, capacity) and `bookings` (id, event_id, customer_email, status, created_at), with foreign keys and `CHECK` constraints.

**Junior trap:** write routes first (`/getEvents`, `/createBooking`, `/deleteBooking/:id`), return raw table rows, and hand-write frontend types to match.

**Why it bites:** the frontend gets coupled to database columns, so renaming one breaks the UI. Hand-written types drift silently. Verb URLs multiply with no rules. And the frontend can't start until the backend is done.

**Senior way:** nouns in URLs, HTTP methods as verbs, meaningful status codes, responses shaped for the consumer, types generated from one source of truth. Cancel is a `POST` to an action, not a `DELETE`, because a cancelled booking still exists (history, refunds, audit).

**Shortcut is fine when:** a solo developer in one Next.js app with server actions or tRPC gets type safety without a spec, and that's often the right call. Contract-first pays off when there's a second consumer: a mobile app, a partner, another team.

**Break it:** rename a response field in the spec, regenerate types, and watch the TypeScript compiler find every broken spot in the frontend.

## 4. Errors are part of the API (core)

**Understand:** clients act on your errors. An error format is as much a part of the contract as a success response.

**Build:**

- Every error returns `application/problem+json` (RFC 9457 problem details): `type`, `title`, `status`, `detail`, plus an `errors` array for field-level validation problems.
- One Fastify error handler maps everything: Zod errors to 400 or 422, not found to 404, business rules ("event is full") to 409, and everything unexpected to a generic 500 with a request ID, never a stack trace.
- Log the real error server-side with the same request ID.

**Junior trap:** `200 { success: false }`, a different error shape per route, or `res.status(500).send(err.message)`.

**Why it bites:** 200-on-error breaks HTTP clients, retries, caching and monitoring. Different shapes force special cases in the frontend. Raw error messages leak internals (SQL, file paths) to attackers.

**Senior way:** one format, correct status codes, safe public messages, detailed private logs, linked by request ID.

**Shortcut is fine when:** internal scripts and prototypes. But retrofitting an error format later is painful, so APIs others consume should start with one.

**Break it:** send garbage JSON, a missing field, a wrong type, an unknown event, and stop the Postgres container mid-request. Every case should give a clean problem response and a useful log line.

## 5. The last seat (core)

**Understand:** "check, then act" is broken when two requests run at the same time. Correctness under concurrency has to be enforced by the database, not by an `if` in your code.

**Build:**

- An event with capacity 1.
- `scripts/last-seat.ts`: fires 50 booking requests at the same instant (`Promise.all` with `fetch`) and counts how many succeeded.
- Implement booking the junior way first, see it oversell, then fix it two ways and compare:
    - a conditional update: `UPDATE events SET seats_left = seats_left - 1 WHERE id = $1 AND seats_left > 0 RETURNING ...` inside a transaction with the insert
    - a row lock: `SELECT ... FOR UPDATE` on the event, then check and insert
- Add a `CHECK (seats_left >= 0)` as the final safety net.

**Junior trap:** `SELECT count(*)` of bookings, compare with capacity in JavaScript, then `INSERT`.

**Why it bites:** between the `SELECT` and the `INSERT`, other requests do the same check and also see a free seat. It passes every manual test and fails on launch day.

**Senior way:** make the database the judge, with atomic conditional updates, locks, or constraints, and keep the transaction short.

**Shortcut is fine when:** nothing scarce is at stake. A "like" counter that's off by one doesn't matter; seats, stock and money do.

**Break it:** run the script against each version, ten times each. The junior one should oversell at least sometimes; the fixed ones never. Note which fix is faster under load with `autocannon`.

**Reps:** close the laptop and write the conditional-update version again from memory.

## 6. Safe retries with idempotency keys (core)

**Understand:** networks fail after the server has already done the work. Clients retry. Without protection, a retry repeats the action: a second booking, a second charge.

**Build:**

- Simulate it: after the booking commits, the server waits 3 seconds before responding; the client uses `AbortSignal.timeout(1000)` and retries.
- Watch two bookings appear.
- Fix it with an `Idempotency-Key` header on `POST /bookings`:
    - an `idempotency_keys` table: key (unique), request hash, status, stored response, created_at
    - same key, same body: return the stored response, don't book again
    - same key, different body: 422
    - same key while the first request is still running: 409
- `scripts/retry-storm.ts`: sends the same booking 20 times with one key, some concurrently. Exactly one booking must exist afterwards.

**Junior trap:** disable retries in the client, or "check if a similar booking exists in the last minute."

**Why it bites:** without retries, every network blip loses user actions. Time-window guessing blocks legitimate repeat bookings and still misses slow retries.

**Senior way:** the client generates the key once per user action, and the server stores the outcome under it. This is how payment APIs such as Stripe make retries safe.

**Shortcut is fine when:** the operation is naturally idempotent. `PUT` replacing a resource, or `DELETE`, can be repeated safely without keys.

**Break it:** remove the unique constraint on the key and run the retry storm. Explain why the constraint, not your code, is what made it safe.

## 7. Changing the API without breaking clients (stretch)

**Understand:** once a client is deployed, your API's shape is frozen for that client. Change has to be additive, or staged.

**Build:**

- Freeze a copy of the current frontend as "old client v1."
- Change requirement: bookings now need `ticketType` (`standard` or `vip`).
- Do it expand-and-contract: add it as optional with a default, update the spec and the new client, mark the old behavior deprecated (response header `Sunset` with a date), and plan when it becomes required.
- Decide versioning: URL (`/v2`) vs header vs additive-only. Record the choice in `DECISIONS.md`.

**Junior trap:** make the field required immediately, or rename a field in place.

**Why it bites:** every deployed client (old browser tabs, mobile apps that update slowly, partner integrations) breaks at once.

**Senior way:** additive changes, deprecation with dates, and contract checks in CI (Week 4) that flag breaking diffs.

**Done when:** old client v1 and the new client both work against the same server.

## 8. Graceful shutdown and timeouts (stretch)

**Build:** on `SIGTERM`, stop accepting new requests, let in-flight requests finish (with a 10-second limit), close the Postgres pool, then exit. Set server timeouts (`requestTimeout`, `headersTimeout`) and a Postgres `statement_timeout`.

**Why it matters:** every deploy and every container restart sends `SIGTERM`. Without this, deploys cut off requests mid-booking. Week 4's Docker setup depends on it.

**Break it:** start a slow request, send `kill -TERM`, and confirm the request completes and the process exits cleanly.

---

## Frontend side (core)

`booking-web/`: Vite + React + TypeScript, using `openapi-fetch` with your generated types. Build it against the Prism mock first, then point it at the real API.

- Events list and event detail pages
- A booking form with React Hook Form and a Zod schema, showing server field errors from your problem responses next to the right inputs
- Real loading, error and empty states on every screen (no blank screens, no infinite spinners)
- Cancel in-flight requests with `AbortController` when the user navigates away
- Double-click protection on "Book" plus an idempotency key generated once per submit

Fetch on user events and in a small custom hook. No TanStack Query yet: doing it by hand this week is what makes Week 8 click.

**Junior trap:** `useEffect` that fetches with no cleanup, a boolean `loading` that never handles errors, and race conditions where a slow old response overwrites a newer one.

## Real codebase task

Pick one: `fastify`, `node-postgres` (`pg`) or `undici`.

1. Find where a request enters the library and follow it until it leaves (for Fastify: how a route handler's return value becomes a response).
2. Browse open issues labelled "good first issue" or "help wanted." Pick one with a clear reproduction, reproduce it locally, and write down where in the code the cause lives.
3. If it's small enough, open a pull request. If not, leave a helpful comment with your reproduction.

## Weekly threads

- **Tests:** at minimum, the concurrency and retry scripts as automated tests, plus one test per error type.
- **Numbers:** event-loop delay with and without blocking, export memory A vs B, oversell counts before and after.
- **Decision:** at least one of: conditional update vs row lock, versioning strategy, Fastify vs Express.

## Done when you can

**Do:**

- [ ] Show `/fast` latency collapsing under blocking load, and recovering with the async version
- [ ] Export 1M rows with flat memory, and cancel cleanly mid-download
- [ ] Run the last-seat script ten times with zero oversells
- [ ] Run the retry storm and end with exactly one booking
- [ ] Use the frontend against the real API with every error showing up correctly

**Explain, out loud:**

- [ ] Why one slow synchronous call slows every user
- [ ] What backpressure is and what `pipeline` does that `pipe` doesn't
- [ ] Why cancelling a booking is a `POST`, not a `DELETE`
- [ ] Why "check then insert" oversells, and two ways to fix it
- [ ] How idempotency keys make retries safe
- [ ] How you'd add a required field without breaking existing clients

## Out of scope this week

ORMs, indexes and query tuning (Week 3), Docker beyond running Postgres (Week 4), auth (Week 5), caching and rate limiting (Week 6), TanStack Query (Week 8), queues (Week 9).

## Streams this week

Concept stream ideas, pick 2-3:

- One synchronous line that slowed down every user: the event loop, live
- 50 people, 1 seat: overselling and fixing it live
- The client retried and the user got booked twice: idempotency keys
- Design your API before you write it: contract-first with a mock server

Teaching approaches you could try: run the failing script first and ask chat to guess why; or draw two requests on a timeline in Excalidraw and show exactly where they interleave.

Portfolio video candidate: "Building a booking API that survives 50 people, 1 seat, and a bad network."

## Interview questions for the tutor to use

- What happens to other requests while Node runs a CPU-heavy function?
- Explain backpressure with an example from your own code.
- How do you prevent double-booking when two requests arrive at the same time?
- What's an idempotency key, and how would you implement one?
- How do you version an API? What counts as a breaking change?
- How should an API report errors, and what should never be in an error response?

## Design question

Tickets for a big concert go on sale and 100,000 people try to buy at once, for 20,000 seats. How do you design the booking flow so nothing oversells, the site stays up, and people who don't get a seat find out quickly?