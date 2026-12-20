# Week 12: System design and scale

## Mission

Learn to design systems the way backend interviews and senior engineers expect: structured, quantified, and honest about trade-offs. Then prove the hardest ideas (replication and sharding) in working code, so your designs come from experience instead of diagrams you memorized.

Every week so far ended with one design question. This week makes it the main skill. The junior version of system design is drawing boxes labeled "load balancer," "cache" and "Kafka" because that's what the videos show. The senior version starts from requirements and numbers, adds each piece only when something forces it, and can say exactly what each piece costs.

## What you'll have at the end

- `designs/`: written designs for three systems, each with requirements, estimates, diagrams, data model, API and trade-offs
- `replication-lab/`: Postgres primary and replicas in Docker, with replication lag shown and handled
- `sharding-lab/`: a working sharded setup with a router, consistent hashing, and a resharding exercise
- Recorded mock interviews with feedback from the tutor
- The ability to explain each concept below in 60-90 seconds

## Setup

- Docker Compose for multi-container labs
- Excalidraw for every diagram
- A timer: interview rounds are usually 45-60 minutes, so practice inside that limit
- Your earlier weeks' design question answers in `PROGRESS.md` files; you'll revisit them

## How the week flows

```
1 A design framework (start here)
        │
        ├─► 2 Back-of-the-envelope estimates
        ├─► 3 Building blocks, from your own weeks ─► 4 Replication lab ─► 5 Partitioning and sharding lab
        │                                                                          │
        └─► 6 Consistency and failure ◄────────────────────────────────────────────┘
                     │
                     └─► 7 Three designs on paper ─► 8 Mock interviews
9 Read how real companies did it (stretch)
```

**Core:** 1-8. **Stretch:** 9.

---

## 1. A design framework (core, start here)

**Understand:** a design conversation goes wrong mostly by jumping to the solution. A fixed structure stops that.

**Build:** a one-page template, `designs/TEMPLATE.md`, that you'll use for every design:

1. **Clarify requirements:** what the system must do (functional), and how well (scale, latency, availability, consistency, durability). Write down what's out of scope.
2. **Estimate:** users, requests per second (average and peak), data size per year, read vs write ratio.
3. **API:** the main endpoints or operations.
4. **Data model:** the main entities and how they're accessed (access patterns decide the database).
5. **High-level design:** the simplest diagram that meets the requirements.
6. **Deep dives:** the two or three hardest parts, in detail.
7. **Bottlenecks and trade-offs:** what breaks first as load grows, what you'd change, and what you chose not to do.

Redo your Week 2 concert-ticket design with this template and compare it with what you wrote then.

**Junior trap:** start drawing immediately, add every component you know, never state requirements or numbers.

**Why it bites:** you solve a problem nobody asked about, and every component you add is something you have to defend and something that can fail.

**Senior way:** requirements first, the simplest design that works, then complexity only where the numbers force it.

## 2. Back-of-the-envelope estimates (core)

**Understand:** rough numbers decide designs. A system doing 10 writes per second and one doing 100,000 need completely different architectures.

**Build:** `designs/NUMBERS.md`, your own reference sheet, with numbers you've measured yourself where possible:

- what one Postgres instance handled in your Week 3 and Week 6 tests (reads and writes per second, on your machine)
- what one Node process handled in Week 6
- Redis operations per second from Week 6
- rough latencies: memory vs SSD vs same-datacenter network vs cross-continent (look up a current "latency numbers" reference and note the order of magnitude, not exact values)
- seconds per day (about 86,400, round to 100,000 for quick math), and storage math: rows per day times bytes per row times days

Then practice: estimate requests per second, storage per year and bandwidth for five systems (a URL shortener, a chat app, a photo-sharing app, a job board like yours, a video platform). Show your working.

**Junior trap:** skip numbers, or calculate to three decimal places.

**Senior way:** round aggressively, state assumptions, and use the result to decide whether something fits on one machine.

**Reps:** do one new estimate a day this week in under 5 minutes.

## 3. Building blocks, from your own weeks (core)

You've already built most of the standard pieces. Write one short page per block in `designs/BLOCKS.md`, using your own experience and numbers: what it's for, when you'd add it, what it costs, and how it fails.

- load balancers and stateless app servers (Weeks 1, 11)
- caches and CDNs (Week 6)
- queues and workers (Week 9)
- real-time connections (Week 9)
- databases, indexes and transactions (Week 3)
- rate limiting (Week 6)
- object storage and static hosting (Weeks 7, 10)
- observability (Week 11)

This is your vocabulary for every design.

## 4. Replication lab (core)

**Understand:** replication keeps copies of the database on other servers, for reading at scale and for surviving a failure. Copies are usually a little behind (replication lag), which causes subtle bugs.

**Build** `replication-lab/` in Docker Compose:

- A Postgres primary and two streaming replicas
- An app that writes to the primary and reads from the replicas
- Show replication lag: add an artificial delay (or a heavy write load) and catch a user who saves their profile and immediately sees the old version
- Fix "read your own writes": route a user's reads to the primary for a short time after they write, or read from a replica only once it has caught up to their write
- Promote a replica when the primary is stopped, and note what happens to writes that hadn't replicated yet

**Junior trap:** add read replicas and send all reads there.

**Why it bites:** users see their own changes disappear, and "it saved but didn't save" bug reports arrive that nobody can reproduce.

**Senior way:** decide per read whether slightly stale data is acceptable, and route accordingly.

## 5. Partitioning and sharding lab (core)

**Understand:** partitioning splits one table into pieces inside one database. Sharding splits data across several databases. Sharding raises the ceiling and also makes everything harder: queries across shards, transactions across shards, rebalancing.

**Build:**

- **Partitioning:** partition Week 3's orders table by month with Postgres declarative partitioning. Show queries that skip irrelevant partitions in the plan, and drop an old month instantly instead of running a huge `DELETE`.
- **Sharding,** in `sharding-lab/`: three Postgres containers, and a small router in your app that picks the shard by customer ID
    - first with `hash(id) % 3`, then add a fourth shard and count how many customers would have to move
    - then with consistent hashing (a hash ring with virtual nodes), add the fourth shard again, and compare how many move
    - implement a query that needs every shard ("top 10 customers by spend") and see what it costs
    - pick the shard key deliberately and record in `DECISIONS.md` what queries it makes easy and hard

**Junior trap:** shard early "for scale," or shard by a key that doesn't match how data is queried.

**Why it bites:** every cross-shard query and transaction becomes slow and complicated, and a bad shard key creates hot shards that undo the benefit. Many companies run very large businesses on one well-tuned Postgres with replicas.

**Senior way:** scale up, index, cache, replicate and partition first; shard only when the numbers say a single primary can't keep up with writes or storage, and choose the key from the access patterns.

**Read real code:** read the sharding docs or router code of a Postgres sharding tool (Citus, or a sharding-aware pooler like PgDog or PgCat), and find how it decides which shard a query goes to.

## 6. Consistency and failure (core)

**Understand:** in a distributed system, things fail partially: a network splits, a message is delayed, one service is slow. Every design has to say what happens then.

**Write,** in `designs/CONSISTENCY.md`, with examples from your own weeks:

- CAP in plain words, and the more useful everyday version: when the network is fine, you're still trading latency against consistency
- strong vs eventual consistency, with one feature from your weeks that needs each (seat booking vs a "views" counter)
- idempotency, retries with backoff and jitter, timeouts and circuit breakers (Weeks 2, 6, 9)
- what "exactly once" really means (Week 9)
- single points of failure in your Week 11 setup, and what each would cost to remove

## 7. Three designs on paper (core)

Use the template for each, about 2 hours per design, with diagrams in Excalidraw:

1. **URL shortener:** high read-to-write ratio, short unique codes, analytics on clicks, abuse prevention. Classic, and good for practicing estimates and caching.
2. **Real-time chat:** one-to-one and group messages, online status, message history, delivery when offline, ordering. Builds directly on Week 9.
3. **Video upload and streaming, like YouTube:** upload, processing into several resolutions, storage, delivery through a CDN, view counts, recommendations as a black box. You stream on YouTube; design the system you use.

For each, write the deep dives on the two hardest parts, and end with "what breaks first at ten times the traffic."

## 8. Mock interviews (core)

- Run at least three timed mock interviews with the tutor in `interview mode`, 45 minutes each, using design questions it picks (not the three above)
- Talk out loud the whole time, as you would on a call. Record at least one on stream or audio.
- After each, ask for feedback on: structure, whether you clarified requirements, use of numbers, trade-offs stated, and communication (rambling, jargon, missing "why")
- Redo the weakest one a day later

**Junior trap:** silence while thinking, defending the first idea instead of adjusting to the interviewer's hints, not stating trade-offs.

**Senior way:** think out loud, check assumptions with the interviewer, and say "we could do X, which costs Y; I'd start without it because Z."

## 9. Read how real companies did it (stretch)

Read three engineering blog posts about real systems and summarize each in five lines: what problem forced the change, what they chose, and what it cost them. Good starting points: Discord on storing messages, Figma on scaling Postgres, Stripe on idempotency, and any public postmortem from a major outage.

---

## Frontend side

None this week. If you miss it, add a page to the Week 8 job board that shows your replication lab's lag live, but only after the core is done.

## Real codebase task

The read in concept 5 counts. If you have time, find an issue in a Postgres tool you've used (a pooler, a migration tool, a driver) related to replicas or read routing, reproduce it, and write it up.

## Weekly threads

- **Tests:** the read-your-writes fix and the consistent hashing distribution (keys spread evenly; few keys move when a shard is added).
- **Numbers:** `NUMBERS.md`, keys moved with modulo vs consistent hashing, partition pruning in plans.
- **Decision:** the shard key, when you'd shard at all.

## Done when you can

**Do:**

- [ ] Show replication lag causing a stale read, and your fix
- [ ] Show partition pruning in a query plan and an instant old-data drop
- [ ] Add a shard and show how many keys move with modulo vs consistent hashing
- [ ] Present your three designs, each in 10 minutes, with diagrams
- [ ] Complete three timed mock interviews and redo the weakest

**Explain, out loud:**

- [ ] Your design framework, in order
- [ ] How you estimate requests per second and storage for a new system
- [ ] Replication lag and how to give users read-your-own-writes
- [ ] Partitioning vs sharding, and why to delay sharding
- [ ] Consistent hashing, and why it beats `hash % n` when servers change
- [ ] CAP in plain words, with an example from your own work

## Out of scope this week

Building any of the three designs for real, multi-region deployments, consensus algorithms (Raft, Paxos) beyond knowing what they're for, specific NoSQL databases in depth.

## Streams this week

Concept stream ideas, pick 2-3:

- System design from a beginner's point of view: a framework that actually works
- Database sharding for beginners, with a working demo
- Live mock system design interview: designing YouTube
- Why your app shows old data after saving: replication lag explained

Teaching approaches you could try: let chat give you the requirements and design live; or start from one server and add pieces only when chat's traffic numbers force you to.

Portfolio video candidate: "Database sharding for beginners, with a practical project."

## Interview questions for the tutor to use

The design questions themselves, plus:

- How do you decide between SQL and NoSQL for a new system?
- When would you add a cache, a queue, or a read replica?
- How would you handle a celebrity user with 10 million followers posting?
- What happens to your system if one availability zone goes down?
- How do you avoid a single point of failure in this design?

## Design question

This whole week. As a final one, redo your Week 9 notification system design with everything from this week, and compare the two versions.