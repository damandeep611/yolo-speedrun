# Week 3: Postgres and data

## Mission

Design, index and tune the database for a small online store until slow queries become fast, invalid data becomes impossible, and you can change the schema while the app keeps running.

Most backend bugs and most slowness end up being database problems. The junior relationship with Postgres is "the ORM handles it." The senior one is reading a query plan, knowing why an index is or isn't used, and knowing exactly what a transaction does and doesn't protect.

## What you'll have at the end

- `store-db/`: a schema with constraints, versioned migrations, and a seed script producing millions of rows
- `store-api/`: a small Fastify API on top of it
- `store-admin/`: a React admin table with filters, sorting, URL state and infinite scroll
- `PERF.md`: slow queries, their plans before and after, and timings
- The ability to explain each concept below in 60-90 seconds

## Setup

- Postgres 17 in Docker with `pg_stat_statements` enabled:
  `docker run --name pg-w03 -e POSTGRES_PASSWORD=dev -p 5432:5432 -d postgres:17 -c shared_preload_libraries=pg_stat_statements`
  then run `CREATE EXTENSION pg_stat_statements;` once.
- `psql` (inside the container works: `docker exec -it pg-w03 psql -U postgres`), and optionally a GUI (DBeaver, TablePlus or pgAdmin) for browsing
- Node 22, `pg`, Fastify, a migration tool (`node-pg-migrate`, or plain numbered `.sql` files with a 30-line runner you write yourself)
- Get comfortable with `\d table`, `\di`, `\timing` and `\x` in psql early; you'll use them all week

## The domain

`customers`, `products`, `orders`, `order_items`, `payments`. Seed it big: about 100,000 customers, 10,000 products, 5,000,000 orders and 15,000,000 order items, using `generate_series` and random data in SQL (not a JavaScript loop inserting rows one by one). Big data is the point: problems only appear at scale.

## How the week flows

```
1 Model & constraints ─► 2 SQL fluency ─► 3 Indexes & query plans ─► 4 Transactions & locking
                                                    │                         │
                                     5 Querying from the app (pooling, N+1) ◄─┘
                                                    │
                                     6 Migrations without downtime
                                     7 ORMs, judged fairly            (stretch)
                                     8 Full-text search in Postgres   (stretch)
Frontend side: start after 3, once you have queries worth paginating.
```

**Core:** 1-6 and the frontend side. **Stretch:** 7 and 8.

---

## 1. Model the data, and let the database enforce it (core, start here)

**Understand:** the schema is the one place rules can't be bypassed. Every app, script, admin tool and future developer goes through it.

**Build:** `store-db/migrations/001_init.sql`:

- primary keys (choose `bigint` identity or UUID, and record why in `DECISIONS.md`)
- foreign keys with deliberate `ON DELETE` behavior (can you delete a customer with orders?)
- `NOT NULL` wherever a value must exist, `CHECK` constraints (quantity > 0, price >= 0, status in a known set), `UNIQUE` (customer email)
- money as integer cents or `numeric`, never `float`
- `created_at` / `updated_at` as `timestamptz`
- an `order_items.unit_price` copied at order time (why does the order need its own price copy?)

Then write the seed script.

**Junior trap:** validate only in the app, store money as float, use `timestamp` without time zone, skip foreign keys "for flexibility."

**Why it bites:** the first bulk script, admin fix or second service writes bad data the app never would. Floats turn 0.1 + 0.2 into 0.30000000000000004 on someone's invoice. Timestamps without zones break the moment users or servers span time zones.

**Senior way:** validate in the app for good error messages, and enforce in the database for correctness. Both, not either.

**Shortcut is fine when:** prototypes you'll throw away. But constraints are cheapest on day one and painful to add to dirty data later.

**Break it:** with `psql`, try to insert an order item with quantity 0, an order for a customer that doesn't exist, two customers with the same email, and delete a customer who has orders. Every one should fail with a clear constraint error.

## 2. SQL fluency (core)

**Understand:** most "slow ORM" and "complex app logic" problems are one good query away from solved.

**Build:** `store-db/queries.sql`, written and checked against real data:

1. Revenue per day for the last 30 days
2. Top 10 customers by lifetime spend, with their order count
3. Each customer's first and most recent order date (window functions)
4. Running total of revenue by day (window function with `SUM() OVER`)
5. Products never ordered (anti-join with `NOT EXISTS`)
6. The latest order per customer (`DISTINCT ON`, or `ROW_NUMBER()`)
7. Month-over-month revenue growth in percent (`LAG`)
8. Customers whose average order value rose compared with the previous quarter (a CTE or two)

**Junior trap:** fetch rows into JavaScript and loop, group and sort there.

**Why it bites:** moving millions of rows over the network to do what the database does in milliseconds, with more code and more bugs.

**Senior way:** push set-based work into SQL; keep the app for business decisions and presentation.

**Shortcut is fine when:** logic that genuinely isn't set-based, or needs other services' data, belongs in the app.

**Reps:** on a later day, rewrite queries 3, 6 and 7 from scratch without looking.

## 3. Indexes and query plans (core)

**Understand:** an index is a sorted structure (usually a B-tree) that lets Postgres jump to rows instead of reading the whole table. The query plan shows what Postgres actually chose to do, and why.

**Build:** pick the five slowest real queries (use `pg_stat_statements` after running the API, plus your queries above). For each:

1. run `EXPLAIN (ANALYZE, BUFFERS)` and write down the plan type and time
2. add the index you think helps, and predict the new plan before running it
3. compare, and record both in `PERF.md`

Cover these index kinds at least once: a composite index where column order matters (`orders(customer_id, created_at)`), a partial index (`WHERE status = 'pending'`), an expression index (`lower(email)`), and a covering index with `INCLUDE`.

Create indexes on the big tables with `CREATE INDEX CONCURRENTLY`, and note why.

**Junior trap:** index every column, or add indexes by guessing and never checking the plan.

**Why it bites:** every index slows down every write and costs disk and memory. Unused indexes are pure cost. And a guessed index often isn't used at all.

**Senior way:** find slow queries from real data (`pg_stat_statements`), read the plan, add the smallest index that changes it, verify, and remove indexes nothing uses (`pg_stat_user_indexes`).

**Shortcut is fine when:** small tables (a few thousand rows) are fine with sequential scans. Postgres often picks one on purpose.

**Break it:** write a query that has a perfect index but doesn't use it: a function on the column, a leading wildcard `LIKE '%term'`, or the wrong composite column order. Explain each from the plan.

**Read real code:** open GitLab's `db/structure.sql` (a huge real-world schema). Pick one table, list its indexes, and guess which query in the product each one serves. This is practice at reading a schema you didn't design.

## 4. Transactions, isolation and locking (core)

**Understand:** a transaction groups changes so they all happen or none do. Isolation levels decide what concurrent transactions can see of each other. Locks are how Postgres makes that work, and how you get deadlocks.

**Build, using two `psql` sessions side by side:**

- **Lost update:** two sessions read a product's stock, both subtract in "app logic," both write. Show a sale disappearing. Fix it with an atomic update, with `SELECT ... FOR UPDATE`, and with `REPEATABLE READ` plus a retry. Compare.
- **Isolation levels:** show a non-repeatable read under `READ COMMITTED` (the default), and show `REPEATABLE READ` preventing it.
- **Serialization failures:** run two conflicting transactions under `SERIALIZABLE` and get error `40001`. Write a small retry wrapper in the API for it.
- **Deadlock:** two sessions lock two rows in opposite orders. Get `deadlock detected`, then fix it by always locking in a consistent order.
- **Long transactions:** keep one open while running an `ALTER TABLE` in another session, and watch everything queue behind it.

**Junior trap:** read, change in JavaScript, write back, with no transaction, or one huge transaction around an entire request, including external API calls.

**Why it bites:** the first loses updates under concurrency. The second holds locks for seconds while waiting on the network, so everything else waits too.

**Senior way:** short transactions, atomic statements where possible, explicit locks where needed, consistent lock order, retries for serialization failures, and timeouts (`lock_timeout`, `statement_timeout`) so nothing waits forever.

**Shortcut is fine when:** `READ COMMITTED` with atomic statements is correct for most web apps. `SERIALIZABLE` everywhere is rarely worth its retries.

**Reps:** draw the lost-update timeline in Excalidraw from memory, then the deadlock timeline.

## 5. Querying from the app: pooling and N+1 (core)

**Build:**

- An endpoint `GET /orders?customerId=` that returns orders with their items. Write it the N+1 way first (one query for orders, one per order for items), then with a single join or `json_agg`. Log the query count and time for a customer with 200 orders.
- Load test it with `autocannon` and a pool of 5, then 50, then 500 connections. Watch what happens to Postgres (`SELECT count(*) FROM pg_stat_activity`) and to latency.

**Junior trap:** a new connection per request, a pool sized "as big as possible," N+1 queries hidden inside loops or ORM lazy loading.

**Why it bites:** each Postgres connection is a whole process using memory; hundreds of them make the database slower, not faster. N+1 turns one request into hundreds of round trips.

**Senior way:** a small, fixed pool per app instance (think in tens, not hundreds), and queries shaped around what the screen needs. In front of many app instances or serverless functions, a pooler such as PgBouncer.

**Shortcut is fine when:** N+1 on a list of five items no one loads often costs nothing measurable. Measure before you optimize.

## 6. Migrations without downtime (core)

**Understand:** on a live app, a schema change runs while old code is still serving traffic. Some changes lock tables; some break the old code.

**Build:** with the API under constant light load (`autocannon` running), do these safely, as numbered migrations:

1. Add a nullable column `orders.coupon_code`
2. Add a `NOT NULL` column with a default (and check that it's fast on 5M rows, and why)
3. Make an existing column `NOT NULL` without a long lock: add a `CHECK ... NOT VALID`, then `VALIDATE CONSTRAINT`, then `SET NOT NULL`
4. Rename `customers.name` to `full_name` without breaking the running API, using expand and contract: add the new column, write to both, backfill in batches, switch reads, drop the old column later
5. Add an index with `CONCURRENTLY`

Set `lock_timeout` in each migration so a blocked migration fails fast instead of freezing the app.

**Junior trap:** `ALTER TABLE ... RENAME COLUMN` with the app running, a backfill as one giant `UPDATE`, migrations edited after they ran.

**Why it bites:** the rename breaks the deployed code instantly. A single 5M-row `UPDATE` holds locks and bloats the table. Editing applied migrations makes environments drift apart.

**Senior way:** migrations are append-only, small, reversible where possible, and split into steps that each work with both the old and new code.

**Shortcut is fine when:** before launch, with no real users, just change things directly.

**Break it:** run the unsafe rename while the load test runs and count the errors. Then run the expand-and-contract version and get zero.

## 7. ORMs, judged fairly (stretch)

**Build:** implement the same three queries (an order with items, top customers, and the paginated orders list) in Drizzle and in Prisma. Log the SQL each one generates (both can print it) and compare it with your hand-written SQL in `EXPLAIN ANALYZE`.

**Decision for `DECISIONS.md`:** for a new startup project, which would you choose: raw SQL with `pg`, a query builder (Kysely, Drizzle) or a full ORM (Prisma)? Why?

**The honest trade-off:** ORMs speed up the boring 80% and give you types and migrations; they hide the SQL, which is where the bugs and the slowness live. Most strong teams use one and drop to SQL for the queries that matter.

## 8. Full-text search in Postgres (stretch)

Add product search with a `tsvector` column, a GIN index and `websearch_to_tsquery`. Compare it with `ILIKE '%term%'` on 10,000 products, in the plan and in time. Note when you'd reach for a separate search engine instead.

---

## Frontend side (core)

`store-admin/`: Vite + React + TypeScript, React Router.

- An orders table: filter by status and date range, search by customer email (debounced), sort by date or total
- **All table state lives in the URL** (`useSearchParams`): refresh, back button and shared links restore the exact view
- Cursor (keyset) pagination on the API: `WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT 50`, with a matching index. Compare it with `OFFSET` at page 10,000 and put both numbers in `PERF.md`.
- Infinite scroll with `IntersectionObserver`, plus a "load more" fallback button for keyboard users
- Empty, loading and error states; the filters keep their values while results load

**Junior trap:** filters in `useState` (lost on refresh), `OFFSET` pagination over millions of rows, a fetch on every keystroke.

Still no TanStack Query: feel the pain of handling stale responses and caching by hand.

## Real codebase task

Pick one: `node-pg-migrate`, `drizzle-orm`, `kysely` or `postgres.js`.

1. Find how it builds and sends a query: follow one `select` from the public API to the moment SQL goes over the wire.
2. Find an open issue about generated SQL, migrations or types with a clear reproduction. Reproduce it, locate the cause, and write it up in a comment or pull request.

## Weekly threads

- **Tests:** constraint tests (bad data is rejected), a concurrency test for the lost-update fix, and a migration test that runs all migrations on an empty database.
- **Numbers:** every slow query before and after in `PERF.md`, N+1 vs join, offset vs cursor.
- **Decision:** IDs (bigint vs UUID), raw SQL vs ORM, or how you handled the rename.

## Done when you can

**Do:**

- [ ] Show every bad-data case rejected by a constraint
- [ ] Write the eight queries, and rewrite three from memory
- [ ] Take at least five real queries from slow to fast, with plans to prove it
- [ ] Reproduce and fix a lost update and a deadlock
- [ ] Rename a column under load with zero errors
- [ ] Use the admin table with filters, URL state and infinite scroll on 5M orders

**Explain, out loud:**

- [ ] How a B-tree index finds a row, and why column order matters in a composite index
- [ ] Three reasons Postgres might ignore an index you created
- [ ] What `READ COMMITTED` does and doesn't protect against
- [ ] What causes a deadlock and how to avoid one
- [ ] Why a huge connection pool makes the database slower
- [ ] How to rename a column on a live system

## Out of scope this week

Replication and sharding (Week 12), Redis and caching (Week 6), Docker Compose and CI (Week 4), managed databases beyond an optional RDS look, TanStack Query (Week 8).

## Optional: RDS

If your budget alert exists: create the smallest free-tier-eligible RDS Postgres instance, connect from your machine, and compare its settings (parameter group, backups, maintenance window) with your local one. Delete it the same day, including its final snapshot if you don't need it, and check Billing.

## Streams this week

Concept stream ideas, pick 2-3:

- Making a 5-million-row query 1,000 times faster, reading the plan live
- The bug that loses your sales: lost updates and how transactions really work
- Renaming a column without breaking production
- Why `OFFSET` pagination dies at page 10,000

Teaching approaches you could try: predict the query plan before running it and let chat bet on it; or draw a B-tree on the whiteboard and walk one lookup through it by hand.

Portfolio video candidate: "Indexes explained on 5 million rows: before and after, with query plans."

## Interview questions for the tutor to use

- How does a database index work? When would you not add one?
- A query got slow in production. Walk me through how you investigate.
- What are transaction isolation levels? Which one does Postgres use by default?
- How do you prevent two users from overwriting each other's changes?
- How would you add a `NOT NULL` column to a table with 50 million rows?
- ORM or raw SQL: what are the trade-offs?

## Design question

A store has five years of order history and is growing fast. The admin dashboard and the customer "my orders" page are both getting slower. How would you store and query that history so both stay fast? Think about indexes, archiving old data, partitioning by date, and read replicas, and say what you'd do first.