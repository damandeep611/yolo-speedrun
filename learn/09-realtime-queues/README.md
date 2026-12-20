# Week 9: Real-time, queues and background jobs

## Mission

Move slow work out of the request path and push live updates to users, in a system that runs as more than one process and keeps working when parts of it fail. Finish with a Python scraping pipeline that feeds your Week 8 job board.

The junior version of this week is a WebSocket demo that works with one browser tab and one server, and a `setTimeout` that "sends the email later." The senior version survives reconnects, restarts, duplicate messages, a crashed worker and a second server instance.

## What you'll have at the end

- Live seat availability added to the Week 2 booking app, working across two API instances
- A background job system with retries, backoff and a dead-letter queue, first with BullMQ on Redis, then with Amazon SQS
- A transactional outbox, so events are never lost or sent for rolled-back changes
- `scraper/`: a Python pipeline that collects job postings and loads them into the Week 8 job board's database
- The ability to explain each concept below in 60-90 seconds

## Setup

- Your Compose setup with Postgres, Redis and nginx (from Weeks 1, 4 and 6)
- Node: `ws`, `ioredis`, `bullmq`, `@aws-sdk/client-sqs`
- Python 3.12 or newer with `uv` (or `venv` + `pip`): `httpx`, `selectolax` or `beautifulsoup4`, `playwright`, `psycopg`
- An AWS budget alert, before the SQS part

## How the week flows

```
1 Polling vs SSE vs WebSockets (start here)
        │
        └─► 2 A WebSocket server that survives reality ─► 3 Scale across instances with Redis pub/sub
                                                                        │
4 Background jobs with retries ─► 5 Delivery guarantees and idempotent jobs ─► 6 The transactional outbox
                                                                                         │
                                             7 Amazon SQS ◄──────────────────────────────┘
8 Python scraping pipeline (independent: start any time after 4)
9 Fan-out at scale and Kafka, on paper (stretch)
Frontend side: grows with 1-3.
```

**Core:** 1-8 and the frontend side. **Stretch:** 9.

---

## 1. Polling vs server-sent events vs WebSockets (core, start here)

**Understand:** there are three common ways to get updates from server to browser. Polling asks repeatedly. Server-sent events (SSE) keep one HTTP response open and stream events down it. WebSockets upgrade a connection into a two-way channel.

**Build:** the same "seats left" counter for an event, three ways:

- polling every 2 seconds
- SSE with `EventSource`, including `id:` fields so the browser can resume with `Last-Event-ID`
- WebSockets with `ws`

For each, measure with 200 simulated clients (a small script): requests per minute, server memory, how quickly an update arrives, and what happens behind nginx (SSE and WebSockets need proxy settings: buffering off, upgrade headers, long read timeouts). Record the comparison and your choice for this feature in `DECISIONS.md`.

**Junior trap:** WebSockets for everything, or polling every 500 ms.

**Why it bites:** WebSockets bring connection state, reconnection logic, and load balancer and proxy configuration that one-way updates don't need. Aggressive polling multiplies load by the number of open tabs.

**Senior way:** SSE for one-way server-to-client updates (it's plain HTTP and reconnects by itself), WebSockets when the client also sends frequent messages (chat, collaboration, games), and polling when updates are rare or the client is simple.

**Shortcut is fine when:** polling every 30 seconds for a dashboard with a few users is perfectly reasonable.

**Break it:** put nginx in front with default settings and watch SSE events arrive in delayed batches and WebSockets fail to upgrade. Fix both configs.

## 2. A WebSocket server that survives reality (core)

**Understand:** connections drop silently (laptops sleep, phones switch networks, proxies time out idle connections). A real-time server has to notice dead connections and clients have to reconnect and catch up.

**Build:**

- A small message format with a `type` field, validated with Zod on both sides
- Heartbeats: server pings every 30 seconds and terminates clients that don't answer
- Client reconnection with exponential backoff and jitter
- Catch-up after reconnect: the client sends the last event ID it saw, and the server sends what it missed (or tells it to refetch)
- Authentication on connect using the Week 5 session cookie, checked during the upgrade
- Backpressure: watch `bufferedAmount` and drop or disconnect clients that can't keep up

**Junior trap:** no heartbeats, reconnect immediately in a tight loop, no catch-up, authentication sent as the first message (or not at all).

**Why it bites:** the server holds thousands of dead connections. A server restart makes every client reconnect at the same instant (a self-inflicted stampede, like Week 6). Users silently miss updates during a reconnect and see wrong data.

**Senior way:** heartbeats, backoff with jitter, resumable streams, authentication at the upgrade, and slow clients handled deliberately.

**Break it:** restart the server with 200 clients connected. Compare the reconnect spike with and without jitter. Turn off Wi-Fi on a real browser for 30 seconds and confirm it catches up correctly.

## 3. Scale across instances with Redis pub/sub (core)

**Understand:** with two server instances, a booking handled by instance A must reach browsers connected to instance B.

**Build:**

- Run two API instances behind nginx, with browsers spread across them
- When a booking commits, publish a message to a Redis channel; every instance subscribes and pushes it to its own connected clients
- Show an update made through instance A appearing in a browser connected to instance B

**Junior trap:** keep connected clients in an in-memory list and broadcast from there.

**Why it bites:** it works perfectly with one instance and silently breaks the day you scale to two, for about half your users.

**Senior way:** a shared message bus between instances, with each instance responsible only for its own connections.

**Note:** Redis pub/sub is fire-and-forget: a subscriber that's down misses messages. That's fine here (clients catch up on reconnect) but not for work that must happen, which is why concepts 4-7 use queues instead.

## 4. Background jobs with retries (core)

**Understand:** slow or unreliable work (sending emails, generating PDFs, calling third-party APIs) shouldn't run inside a web request. A queue stores the job; separate worker processes run it.

**Build** with BullMQ on Redis:

- After a booking, enqueue "send confirmation email" (log it, or use a local mail catcher like Mailpit in Compose) and "generate PDF ticket"
- A separate worker process with concurrency limits
- Retries with exponential backoff, a maximum number of attempts, and failed jobs kept for inspection (your dead-letter queue)
- A small page or script to inspect, retry and discard failed jobs
- Graceful worker shutdown: finish the current job before exiting (Week 2's lessons again)

**Junior trap:** do the work inside the request, or fire-and-forget with `setTimeout` or an unawaited promise.

**Why it bites:** users wait for slow work, requests time out, and work in a forgotten promise disappears when the process restarts, with no record that it ever existed.

**Senior way:** a durable queue, workers that can be scaled and restarted independently, retries with backoff, and a place where failures go to be looked at.

**Break it:** kill the worker in the middle of a job and confirm the job runs again after restart. Make the email job fail 3 times and succeed on the 4th, then make one fail permanently and find it in the failed jobs.

## 5. Delivery guarantees and idempotent jobs (core)

**Understand:** most queues deliver at least once: if a worker crashes after doing the work but before acknowledging it, the job runs again. "Exactly once" is achieved by making jobs safe to repeat.

**Build:**

- Show a duplicate: a worker that sends the email, then crashes before completing the job. The email goes out twice.
- Make the job idempotent: record "confirmation sent for booking 123" in Postgres with a unique constraint, and skip if it exists (Week 2's idempotency idea, applied to jobs)
- Give each job a deterministic ID (for example `confirm:booking:123`) so enqueuing the same work twice creates one job

**Junior trap:** assume every job runs exactly once.

**Why it bites:** duplicate emails, double charges and double-counted analytics, appearing rarely and unpredictably.

**Senior way:** design every job to be safe to run twice.

**Reps:** write an idempotent job wrapper from scratch.

## 6. The transactional outbox (core)

**Understand:** "save to the database, then enqueue a job" has a gap: if the process dies between the two, the booking exists but no email is ever sent. If you enqueue first and the transaction rolls back, an email goes out for a booking that doesn't exist.

**Build:**

- An `outbox` table: in the same transaction as the booking, insert an outbox row describing the event
- A relay process that reads unsent outbox rows (`FOR UPDATE SKIP LOCKED`, so several relays don't grab the same row), enqueues them, and marks them sent
- Show both failure modes happening without the outbox, and neither happening with it

**Junior trap:** write to the database and publish to the queue as two separate steps.

**Why it bites:** lost events and phantom events, which surface later as "the customer never got their ticket" with no trace of why.

**Senior way:** the event is written atomically with the change it describes, and delivered at least once from there.

**Break it:** kill the process between commit and enqueue in the naive version (an injected crash), and show the missing email. Run the same crash with the outbox and show it's delivered after restart.

## 7. Amazon SQS (core)

**Understand:** SQS is AWS's managed queue. You don't run servers for it, and it has its own semantics: visibility timeouts, long polling, dead-letter queues and standard vs FIFO queues.

**Build:**

- A standard queue plus a dead-letter queue with a redrive policy (send to the DLQ after 3 failed receives)
- Move the PDF ticket job from BullMQ to SQS: the outbox relay sends to SQS; a worker long-polls, processes and deletes messages
- Set the visibility timeout longer than a job takes, and extend it for slow jobs
- An IAM role or user allowed to use only these two queues
- Compare BullMQ and SQS in `DECISIONS.md`: operations, cost, features, local development

**Junior trap:** short polling in a tight loop, a visibility timeout shorter than the job, no dead-letter queue.

**Why it bites:** short polling burns requests (and money) while finding nothing. A too-short visibility timeout makes a second worker pick up a job that's still running, causing duplicates. Without a DLQ, a poison message retries forever.

**Senior way:** long polling, visibility timeouts matched to job duration, DLQs with alarms on them (Week 11), and idempotent workers.

**Cost:** SQS includes a generous monthly free tier of requests; long polling keeps you well inside it. Check current pricing, and delete the queues when you're done unless you'll use them in Week 11.

## 8. Python scraping pipeline (core)

**Understand:** a reliable scraper is a pipeline: fetch politely, store raw pages, parse separately, clean and deduplicate, load idempotently. Most scrapers break because these steps are tangled together.

**Build** `scraper/`, feeding the Week 8 job board's database:

- **Sources:** the official Hacker News API (for monthly "Who is hiring?" threads) and a practice site made for scraping (`quotes.toscrape.com` or `books.toscrape.com`) to practice HTML parsing. Only scrape sites whose terms and `robots.txt` allow it.
- **Fetch politely:** respect `robots.txt` (`urllib.robotparser`), identify your scraper in the `User-Agent`, rate-limit per domain, retry with backoff on errors and `429`, use conditional requests (`ETag`, `If-Modified-Since`) when supported
- **Store raw first:** save raw responses (files or a table) before parsing, so a parser bug never means re-scraping
- **Parse and clean:** extract fields into a Pydantic model, normalize (company names, locations, remote or not, salary ranges where present), and log anything that fails validation
- **Load idempotently:** upsert into Postgres with `INSERT ... ON CONFLICT` on a stable key, so re-running never creates duplicates
- **Schedule it:** enqueue a scrape as a job (BullMQ or SQS) instead of a cron script on your laptop
- **JavaScript-heavy pages:** use Playwright only for one page that truly needs it, and compare time and memory with plain `httpx`

**Junior trap:** one script that fetches, parses and inserts in a loop, no delays, no raw storage, `INSERT` without conflict handling, ignoring `robots.txt` and terms.

**Why it bites:** one layout change crashes everything and you've lost the fetched data. Duplicates pile up. Aggressive scraping gets your IP blocked and can be a legal problem.

**Senior way:** separated stages, politeness by default, raw data kept, validation with logging, idempotent loads, and a clear check of what you're allowed to collect.

**Break it:** change the parser so one field fails, re-run parsing from stored raw pages without fetching again, and confirm nothing is duplicated.

This pipeline is a strong freelancing showcase on its own: many clients ask for exactly this.

## 9. Fan-out at scale and Kafka, on paper (stretch)

Sketch how live updates would work for an event with 500,000 viewers, and how a Kafka log differs from a queue like SQS (consumer groups, replay, ordering per partition). If curious, run a single-node Kafka-compatible broker (Redpanda) in Docker and replay a topic from the start.

---

## Frontend side (core)

In the Week 2 booking app (or the Week 8 job board for live new-job notifications):

- **Live seat count** that updates without refresh
- **Optimistic booking:** the seat count drops immediately on click, and rolls back with a clear message if the server rejects it (sold out, payment failed)
- **Connection state shown honestly:** a small "reconnecting…" indicator, disabled actions that need a live connection while offline, and a refetch on reconnect so nothing stale stays on screen
- **Notifications** that are accessible: an `aria-live` region announces updates without stealing focus

**Junior trap:** UI that shows stale numbers forever after a silent disconnect, optimistic updates with no rollback.

## Real codebase task

Pick one: `ws`, `bullmq` or `socket.io`.

1. Find how one mechanism works inside (for `bullmq`: how a stalled job is detected and retried; for `ws`: how ping and pong are handled).
2. Find an open issue with a clear reproduction, reproduce it, and write up the cause, as a comment or a pull request.

## Weekly threads

- **Tests:** a job runs once despite being enqueued twice; the outbox delivers after an injected crash; the WebSocket message schema rejects bad messages; the scraper loader is idempotent.
- **Numbers:** polling vs SSE vs WebSockets load, the reconnect spike with and without jitter, scraper pages per minute and failure rate.
- **Decision:** SSE vs WebSockets for this feature, BullMQ vs SQS.

## Done when you can

**Do:**

- [ ] Show a live update crossing from one server instance to a browser connected to another
- [ ] Restart the server with 200 clients and show a smooth, jittered reconnect
- [ ] Kill a worker mid-job and show the job completing once, after restart
- [ ] Show the outbox surviving an injected crash between commit and enqueue
- [ ] Process jobs from SQS with a working dead-letter queue
- [ ] Run the scraper twice and show zero duplicates in the job board

**Explain, out loud:**

- [ ] When you'd choose polling, SSE or WebSockets
- [ ] Why in-memory client lists break with two instances
- [ ] What "at least once" delivery means, and how idempotent jobs handle it
- [ ] The two failure modes the outbox pattern prevents
- [ ] What an SQS visibility timeout is and what goes wrong if it's too short
- [ ] How you'd build a scraper that's polite, reliable and doesn't create duplicates

## Out of scope this week

Kafka in production, WebRTC, CRDTs and collaborative editing, mobile push notifications, deploying any of this to AWS beyond SQS (Week 11).

## Streams this week

Concept stream ideas, pick 2-3:

- Polling vs SSE vs WebSockets, measured side by side
- Why your WebSocket app breaks when you add a second server
- The bug where the email never gets sent: the outbox pattern
- Building a polite, reliable scraper in Python, live

Teaching approaches you could try: kill processes on screen at the worst moment and ask chat what will happen; or draw each process as a box and trace a message through, including where it can be lost.

Portfolio video candidate: "From scraper to live dashboard: a reliable data pipeline with queues and real-time updates."

## Interview questions for the tutor to use

- WebSockets vs SSE vs polling: when would you use each?
- How do you scale WebSocket connections across several servers?
- What happens if a worker crashes halfway through a job?
- What's the transactional outbox pattern, and what problem does it solve?
- At-least-once vs exactly-once delivery: what can you actually guarantee?
- How would you design a scraper that runs daily on thousands of pages?

## Design question

Design a notification system for an app with millions of users: in-app, email and push notifications, user preferences, retries for failed deliveries, rate limits so nobody gets spammed, and the ability to send one announcement to everyone without taking the system down.