# Week 13: Capstone

## Mission

Design, build and ship one production-style full stack application where you make every architecture decision and AI only types. Then package everything from the 13 weeks so it gets you hired.

This is the proof. Every earlier week practiced one skill in isolation. Here you combine them under your own judgment, with nobody's brief telling you which choice to make, and you write down why you made each one.

## What you'll have at the end

- A flagship project in **its own public GitHub repository** (recruiters should find it without digging through `learn/`), linked from here
- A design doc written before any code, and decision records written during the build
- A live deployment on AWS created by your own Terraform, with CI/CD and monitoring
- Tests, load test numbers and Web Vitals
- A 10-15 minute walkthrough video
- Your resume, GitHub profile and LinkedIn updated with what you built and measured
- A retrospective of the 13 weeks

## The time box

One week is short for a full product. That's deliberate: real work has deadlines, and scoping is a senior skill. Plan for:

- **Day 1:** pick the project, write the design doc, cut the scope
- **Days 2-5:** build, with the deployment pipeline working from day 2
- **Day 6:** harden, measure, document
- **Day 7:** walkthrough video, job-search packaging, retrospective

If it runs over, cut features, not the design doc, tests, deployment or write-up. A small finished product beats a big unfinished one every time.

## 1. Pick the project

Choose something you'd actually use or could sell to a freelance client, that naturally needs most of what you learned. Some options:

- **Uptime monitor and status page:** scheduled checks (jobs and queues), alerts, public status pages (static and revalidated rendering), incident history, multi-user teams
- **Freelance client portal:** projects, file uploads to S3, invoices, comments in real time, roles for you and your clients
- **Job application tracker with scraping:** your Week 9 pipeline, plus tracking, reminders and analytics
- **Your own idea,** if it has users, data, background work and something real-time or performance-sensitive

Whatever you pick, it should include: authentication and authorization, a relational data model with real constraints, at least one background job flow, at least one real-time or performance-critical feature, a React or Next.js frontend you're proud of, and deployment through your own infrastructure.

**Junior trap:** pick something huge ("a full SaaS with payments, AI and a mobile app") or a tutorial clone.

**Senior way:** a small, real product with one hard part done very well.

## 2. Design doc first (day 1)

Write `DESIGN.md` before any code, using your Week 12 framework, plus:

- **Context and goals:** what problem, for whom, and what success looks like
- **Non-goals:** what you're deliberately not building this week
- **Requirements and estimates:** functional and non-functional, with rough numbers
- **Architecture diagram** (Excalidraw)
- **Data model and API**
- **Key decisions with alternatives:** rendering strategy, auth approach, queue choice, hosting, and why
- **Risks and unknowns:** what might not work, and how you'll find out early
- **Rollout and operations:** how it deploys, what's monitored, what alarms exist
- **Cost:** monthly estimate at launch scale

Then ask the tutor to review it as a staff engineer would: challenge every component, ask what you'd cut, and find the riskiest assumption. Revise it. Keep the review notes in the doc.

## 3. Build: you decide, AI types

Use AI agents freely to write code, but under these rules:

- **You write the decisions.** Every architectural choice comes from your design doc or a new decision record, never from accepting whatever an agent suggests.
- **Small, specified tasks.** Give the agent one focused task at a time with clear constraints ("add an idempotent job for X using the outbox table; no new dependencies"), not "build the dashboard."
- **You review every diff** as if a junior colleague wrote it: correctness, the junior traps from your weeks, security, tests. Reject what you wouldn't approve in a pull request.
- **You write or specify the tests** for the important behavior; the agent can help implement them.
- **Record in `AI-LOG.md`** (short lines) where AI helped, where it was wrong, and what you caught. This is honest, interesting material for interviews and your video.

The tutor's role changes this week: it acts as a reviewer and a sounding board, not a guide. Ask it to review diffs and challenge decisions.

**Junior trap:** let the agent pick the architecture, accept large diffs unread, discover what the code does when it breaks.

**Senior way:** AI as a fast pair of hands under your direction, with your judgment as the bottleneck on purpose.

## 4. Production quality checklist

By the end of day 6:

**Backend and data**
- [ ] Constraints in the database, migrations versioned and backward compatible
- [ ] Consistent error format, input validation at every boundary
- [ ] Concurrency handled where anything is scarce or counted
- [ ] Background work through a queue, idempotent, with a dead-letter path
- [ ] Authentication, authorization checked on every request, security headers

**Frontend**
- [ ] Loading, error and empty states everywhere
- [ ] Server state handled cleanly (Server Components and/or TanStack Query, with reasons)
- [ ] Accessible: keyboard usable, labeled forms, axe checks passing
- [ ] Web Vitals measured and acceptable on a throttled connection

**Infrastructure and operations**
- [ ] Created entirely by Terraform; destroy and recreate works
- [ ] CI runs tests on every pull request; CD deploys on merge with rollback
- [ ] Secrets in a store, least-privilege roles, no long-lived keys
- [ ] Structured logs, a dashboard, at least three alarms tied to user-visible symptoms
- [ ] Cost estimate written, budget alert active

**Evidence**
- [ ] Tests at the right layers, all green in CI
- [ ] A k6 load test with results and the bottleneck you found
- [ ] Before-and-after numbers for at least one optimization

## 5. Documentation (day 6)

The repo's `README.md` is what a hiring manager reads in 90 seconds. Make it count:

- one paragraph on what it is and who it's for, plus a link to the live app and the video
- the architecture diagram
- a "key decisions" section linking to your decision records
- an "interesting problems" section: three hard problems you hit and how you solved them, with numbers
- how to run it locally in one command, and how it's deployed
- what you'd do next with more time

## 6. Walkthrough video (day 7)

10-15 minutes, chill and talkative, the way you want your channel to feel:

- the problem and a quick demo
- the architecture and the two or three decisions you're proudest of, with the alternatives you rejected
- one hard bug or problem, told as a story
- the numbers
- what AI did and didn't do well in the build
- what you'd change

This doubles as interview practice: it's almost exactly the "tell me about a project you built" question.

## 7. Package the 13 weeks for the job search (day 7)

- **GitHub:** pin the capstone and your best 3-4 weekly repos or folders (strong candidates: the Week 1 failure museum, the Week 6 performance report, the Week 9 pipeline, the Week 10-11 infrastructure). Write a short profile README linking them.
- **Resume:** rewrite your project bullets with specific numbers from your `PERF.md` files and decisions, for example "cut p95 latency from 900 ms to 80 ms with caching and query tuning, measured with k6." Include merged open-source pull requests.
- **LinkedIn:** a post about the 13 weeks with links to the capstone and the video.
- **Interview bank:** collect every "Revisit" interview question from all 13 `PROGRESS.md` files into one list and practice it.

## 8. Retrospective

Write `RETRO.md` (in your own words, not the tutor's):

- what's now automatic that wasn't 13 weeks ago
- what's still shaky, and your plan for it
- how streaming changed your communication, with a clip from week 1 vs week 13 if you can
- what you'd change about this whole plan
- the next 90 days: suggested candidates are Kubernetes, Go for backend services, deeper Postgres internals, or a paid client project

## Done when you can

- [ ] Share one link (the capstone repo) that shows a live, monitored, tested, documented production app
- [ ] Explain every major decision in it and what you'd do differently
- [ ] Walk through the architecture in 5 minutes without notes
- [ ] Point to numbers for performance, reliability and cost
- [ ] Send your updated resume and profile to a real job posting

## Streams this week

- Daily build streams, narrating your decisions and reviews of AI-written code
- One stream presenting the design doc and inviting chat to challenge it
- A final stream: the 90-day retrospective, live

## Interview questions for the tutor to use

At the end of the week, run a full mock "project deep dive" interview on the capstone:

- Walk me through the architecture. Why this and not something simpler?
- What was the hardest bug, and how did you find it?
- How does it behave under load, and what breaks first?
- How do you deploy, and how do you know a deploy went well?
- What would you change if it had 100 times the users?
- How did you use AI, and where did it go wrong?