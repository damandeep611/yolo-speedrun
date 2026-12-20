# learn: a 13-week full stack marathon, learned in public

Thirteen weeks, one theme per week, learned by building, breaking, measuring and reading real code, with an AI agent in the IDE as a tutor that steers instead of spoon-feeding.

**Direction:** full stack now (with React and Next.js done properly, not the bare minimum), moving toward backend and infrastructure roles later. Target: remote roles at startups and mid-size companies in Europe, the USA and Japan.

**Goal:** become the kind of engineer a team trusts with an unfamiliar codebase, and have the repos, numbers and communication skills to prove it.

## How to use this folder

`learn/` lives inside the `yolo-speedrun` repo, next to other folders (`ai-toolkit`, `projects`, `resources`, `scripts`). The tutor only works inside `learn/`.

1. Open `yolo-speedrun` in your IDE as usual.
2. In any agent (Claude, Codex, Cursor, Copilot, Gemini...), say **"read learn/AGENTS.md, then start week 1"** the first time, and **"read learn/AGENTS.md, then resume week N"** after that. `AGENTS.md` is the single source of rules for every agent; `learn/CLAUDE.md` only points Claude Code to it, so never put rules there.
   Switching agents mid-week is fine: `PROGRESS.md` is the shared memory, so say **"wrap up"** before you switch.
3. The agent reads its rules, this plan and the week's brief, then kicks you off.
4. When you stop, say **"wrap up"**. The agent updates the week's `PROGRESS.md` and suggests a commit.

## Folder setup

Rename the existing folders to match the new week order, merge `typescript` into the React week, and add the two new folders. Run this from inside `learn/`:

```bash
cd learn
git mv web-fundamentals  01-web-fundamentals
git mv backend-apis      02-node-apis
git mv postgres          03-postgres
git mv docker            04-docker-ci-testing
git mv auth-security     05-auth-security
git mv redis             06-performance-and-caching
git mv react             07-react
git mv nextjs            08-nextjs
git mv realtime-queues   09-realtime-queues
git mv aws               10-infra-as-code
git mv system-design     12-system-design
mkdir 11-aws-production 13-capstone
touch 11-aws-production/README.md 13-capstone/README.md
git rm -r typescript      # only if it holds nothing but an empty README
git add . && git status   # check that only learn/ files are staged
git commit -m "chore(learn): reorder weeks for full stack to backend/infra path"
```

If `git mv` says a folder is "not under version control", it has no committed files yet: use plain `mv` for that one, then `git add .` picks it up.

Inside every week folder:

| File | Owner | What it is |
| --- | --- | --- |
| `README.md` | The brief (written before the week starts, with any AI) | The week's mission, concepts, traps, experiments and checklist. The agent reads it but never edits it. |
| `PROGRESS.md` | The tutor agent | Where you are, what's solid, what's shaky, questions asked, articulation feedback. |
| `NOTES.md` | You | Your own short notes, in your own words. The agent never writes here. |
| code folders | You | Whatever you build that week, as its own Node project. |

## Weekly threads (every week from Week 2)

Whatever the week's theme, each week also includes:

- **A frontend side:** every backend week ships a proper React client that consumes what you built. You practice React for about nine weeks, not two.
- **A real codebase task:** find an issue in a real open-source repo related to the week, isolate the cause in code you didn't write, and ideally submit a fix. Target: 2-3 merged pull requests by Week 13.
- **Tests:** what you build gets tested, so you can change it without fear.
- **Numbers:** before and after measurements for anything you claim got better.
- **One written decision:** a short decision record (`DECISIONS.md`): the options, what you chose, and why. About 20 minutes.
- **One design question:** a system design question tied to what you built that week, talked through or sketched.

Week 1 has its own versions of these built into its brief.

---

## The 13 weeks

### Week 1: Web fundamentals

**Mission:** serve an app at `https://booking.test` through a reverse proxy and debug every hop of one request.

**You'll be able to:**
- explain and observe a request across DNS, TCP, TLS, proxy and app
- configure nginx as a TLS-terminating reverse proxy with correct forwarded headers
- set session cookies and CORS correctly, and say why the common shortcuts are dangerous
- diagnose a 502, a 504, a dropped cookie or a CORS failure from evidence, not guesses

**Portfolio outcome:** `FAILURES.md` with six debugged failures, a one-request trace with real timings.
**Docker / AWS:** nginx in Docker; optional EC2 deploy with a real certificate.

### Week 2: Node runtime and APIs

**Mission:** build a booking API that stays correct when users collide, clients retry and the frontend depends on its exact shape.

**You'll be able to:**
- explain the event loop, spot code that blocks it, and use streams with backpressure
- design an API contract first (OpenAPI) and generate a typed client from it
- return consistent, useful errors for every failure
- stop two users booking the last seat at the same time
- make retries safe with idempotency keys
- change the API without breaking an older client

**Frontend side:** a booking UI with loading, error and empty states, Zod-validated forms, and request cancellation.
**Portfolio outcome:** an API that survives a concurrency script and a retry storm, with the scripts in the repo.
**Docker / AWS:** Postgres in Docker.
**Design question:** how would you design ticket sales for a concert where 100,000 people try to buy at once?

### Week 3: Postgres and data

**Mission:** design, index and tune a schema until slow queries become fast and invalid data becomes impossible.

**You'll be able to:**
- model relational data and push rules into the database with constraints
- write joins, CTEs and window functions without looking them up
- explain how a B-tree index works and read an `EXPLAIN ANALYZE` plan
- choose the right isolation level or lock, and reproduce a deadlock on purpose
- run migrations without downtime, and judge ORM vs raw SQL per use case

**Frontend side:** a filterable, sortable, paginated table with its state in the URL, plus infinite scroll on cursor pagination.
**Portfolio outcome:** queries on millions of rows, with before and after plans and timings.
**Docker / AWS:** Postgres in Docker; optional RDS session.
**Design question:** how would you store and query a year of order history for a growing store?

### Week 4: Docker, CI and testing as a safety net

**Mission:** containerize a full stack app properly and set up a pipeline that refuses to ship broken code.

**You'll be able to:**
- explain images, layers and containers, and write small, cached, multi-stage images
- run a full stack app with Compose, healthchecks and proper config and secrets
- decide what to unit test, what to integration test, and what to test end to end
- build a GitHub Actions pipeline that lints, tests, builds and pushes an image
- use git beyond basics: rebase, bisect and reflog to find and recover from mistakes

**Frontend side:** component tests with Testing Library, one Playwright end-to-end test running in CI.
**Portfolio outcome:** one-command local setup and a green pipeline badge on the repo.
**Docker / AWS:** the Docker week; push images to ECR.
**Design question:** how would you set up environments and deployments for a team of five shipping daily?

### Week 5: Auth and security

**Mission:** build sessions, JWT and OAuth side by side, then attack your own app and fix what you find.

**You'll be able to:**
- explain what sessions and JWTs really store, and when each breaks
- hash passwords properly and handle resets and expiry
- implement "Sign in with Google" (OAuth2 and OIDC) step by step
- design authorization with roles and permissions
- demonstrate and fix XSS, CSRF and SQL injection in your own code

**Frontend side:** protected routes, session-expiry handling, accessible login and signup forms.
**Portfolio outcome:** an auth comparison repo plus a write-up of the attacks you ran and fixed.
**Docker / AWS:** secrets in AWS Systems Manager Parameter Store.
**Design question:** how would you design login for a web app plus a mobile app plus a partner API?

### Week 6: Performance across layers

**Mission:** make a slow system fast, proving every improvement with numbers.

**You'll be able to:**
- load test an API and read latency percentiles (p50, p95, p99)
- profile Node with flame graphs and find a memory leak
- add Redis caching, handle invalidation, and prevent cache stampedes
- build a rate limiter and explain the algorithm choices
- use HTTP caching headers and CDN behavior correctly

**Frontend side:** React Profiler, bundle analysis, and memoization added only where measurements prove it helps.
**Portfolio outcome:** a performance report with before and after numbers and flame graphs.
**Docker / AWS:** Redis in Docker; optional ElastiCache session.
**Design question:** how would you keep a product page fast during a sale with ten times normal traffic?

### Week 7: React and TypeScript, from the inside

**Mission:** understand why React behaves the way it does, by refactoring messy code until it's clean and fast.

**You'll be able to:**
- explain rendering, reconciliation and exactly why a component re-renders
- design state (local, lifted, derived, server, URL) without reaching for `useEffect` by reflex
- use composition and well-designed custom hooks instead of copy-paste
- write TypeScript that carries real meaning: generics, narrowing, discriminated unions
- structure a growing app by feature so changes stay local

**Portfolio outcome:** a before and after refactor of a bloated, AI-written React app, with the reasoning written up.
**Docker / AWS:** static deploy to S3 and CloudFront.
**Design question:** how would you split a large React app between several teams?

### Week 8: Next.js and server state

**Mission:** build a Next.js app where every rendering and data-fetching choice is deliberate and measured.

**You'll be able to:**
- choose between client, server, static and incremental rendering, and defend the choice
- reason about Server Components vs Client Components
- explain Next.js caching layers and when data goes stale
- manage server state with TanStack Query, including optimistic updates and rollback
- measure and improve Core Web Vitals, and meet basic accessibility standards

**Portfolio outcome:** one page built several ways with Web Vitals compared, plus a production-quality Next.js app.
**Docker / AWS:** Next.js in a container.
**Design question:** where should data fetching live in a Next.js app that also has a separate backend API?

### Week 9: Real-time, queues and background jobs

**Mission:** move work out of the request path and push updates to users, across more than one server process.

**You'll be able to:**
- choose between polling, server-sent events and WebSockets
- build a WebSocket server and scale it across processes with Redis pub/sub
- run background jobs with retries, backoff and dead-letter handling
- explain queues (SQS, RabbitMQ, Kafka) and their delivery guarantees
- build an ethical, resilient scraping pipeline into Postgres

**Frontend side:** live seat availability with optimistic updates, rollback and visible reconnecting states.
**Portfolio outcome:** a real-time app plus a scraper-to-dashboard pipeline (a strong freelancing showcase).
**Docker / AWS:** SQS for jobs.
**Design question:** how would you design a notification system for millions of users?

### Week 10: Infrastructure as code

**Mission:** build an AWS environment entirely from code that you can create and destroy with one command.

**You'll be able to:**
- explain regions, availability zones, VPCs, subnets and security groups
- apply least privilege with IAM
- write Terraform: resources, variables, state and modules
- provision EC2, RDS and S3 in code, then tear everything down cleanly
- estimate what an environment costs before you create it

**Portfolio outcome:** a Terraform repo that stands up a full environment, with an architecture diagram.
**Docker / AWS:** the main AWS foundations week.
**Design question:** how would you separate dev, staging and production safely?

### Week 11: Production on AWS

**Mission:** run a full stack app in production on AWS and handle an incident like an on-call engineer.

**You'll be able to:**
- deploy containers on ECS Fargate behind a load balancer
- set up logs, metrics, traces and alerts (CloudWatch, OpenTelemetry)
- add frontend error tracking and connect it to backend traces
- run an incident: detect, diagnose, fix, write a short postmortem
- keep costs under control and explain the bill

**Frontend side:** error tracking in React and user-facing error states during outages.
**Portfolio outcome:** a live deployment, a dashboard screenshot and a postmortem from a drill.
**Docker / AWS:** the main production week.
**Design question:** how would you deploy with zero downtime and roll back safely?

### Week 12: System design and scale

**Mission:** design systems on paper the way backend interviews expect, then prove one key decision in code.

**You'll be able to:**
- run a structured design: requirements, estimates, API, data model, scaling, trade-offs
- reason about load balancing, replication, partitioning and sharding
- explain consistency trade-offs (CAP) in plain words
- choose where a queue, a cache or a CDN belongs
- prove one design decision (sharding or replication) in a small working demo

**Portfolio outcome:** written designs for three classic systems plus one hands-on sharding or replication demo.
**Docker / AWS:** multi-container setups in Docker.
**Design question:** this whole week.

### Week 13: Capstone

**Mission:** build and ship one production-style full stack app where you make every architecture decision and AI only types.

**You'll be able to:**
- write a design doc before writing code, and defend it
- build the backend, frontend and infrastructure end to end
- deploy it with your own Terraform and observability
- present it in an interview-style walkthrough

**Portfolio outcome:** the flagship repo: design doc, architecture diagram, live deployment, tests and numbers.
**Docker / AWS:** everything from the previous twelve weeks.

---

Week briefs arrive one at a time, adjusted to how the previous week actually went. Kubernetes is deliberately left out: it's the natural next step after these 13 weeks, once Docker, Terraform and ECS feel easy.

## Streams

- **Daily, short:** learning live with the tutor on screen, thinking out loud, off-topic talk welcome. Quality doesn't matter at the start; reps do.
- **2-3 per week, concept streams:** teach the week's main concepts in 30-40 minutes, in your own style.
- **Weekly, optional:** one polished video from the week's portfolio repo.

## Principles

- **Build and break over theory.** Read only what the current problem needs. A week of reading about something you haven't touched is a week lost.
- **Read code you didn't write.** Real senior work is landing in 40,000 unfamiliar lines, ignoring 95% of them, and finding the one broken assumption.
- **Reps make the basics automatic.** Rewrite the same small things until they stop costing thought, so your mind has room for bigger problems.
- **Measure, don't claim.** Every "faster" or "better" comes with numbers.
- **Junior vs senior, honestly.** Know the shortcut, why it bites, the better way, and when the shortcut is the right call anyway.
- **Explain it or you don't know it.** Every concept gets explained out loud before it counts as done.

> "Creativity needs something to work with. It needs patterns, facts, examples, rules, exceptions, and ways of doing things already stored in my memory. I can't think with knowledge I don't have. I can't cook with ingredients I don't have. When the basics aren't automatic yet, my brain gets used up on the basics. That's why the grunt work matters. Repetition isn't the enemy of creativity. It's what packs the basics down so they stop taking up space."

## AWS guardrails

- Before the first AWS session: set an AWS Budget with alerts at $10, $25 and $50, and check when the credits expire.
- You create every AWS resource yourself (by hand or with your own Terraform); the tutor explains, it doesn't run it for you.
- Every AWS session ends with a teardown (`terraform destroy` from Week 10 on) and a quick check of the Billing page.
- Watch the usual credit-eaters: NAT gateways, idle RDS instances, unused public IPv4 addresses and forgotten load balancers.