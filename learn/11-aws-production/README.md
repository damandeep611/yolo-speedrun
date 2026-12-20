# Week 11: Production on AWS

## Mission

Run a real full stack system in production on AWS (web app, background worker, database and queue), deploy it automatically and safely, see inside it while it runs, and handle an incident like an on-call engineer.

Deploying is the easy part. The junior version stops at "it's live." The senior version knows how a deploy can fail and roll back, finds out about problems before users report them, traces a slow request across services, and writes up what happened afterwards.

## What you'll have at the end

- The Week 8 job board (Next.js) and the Week 9 worker running on ECS Fargate behind an Application Load Balancer, with RDS Postgres and SQS, all in your Week 10 Terraform
- A GitHub Actions pipeline that tests, builds, pushes to ECR, runs migrations and deploys on merge, with automatic rollback
- Logs, metrics, traces, dashboards and alarms that email you
- Frontend error tracking linked to backend traces
- `POSTMORTEM.md` from an incident drill
- The ability to explain each concept below in 60-90 seconds

## Before you start: money

This is the most expensive week. An Application Load Balancer, Fargate tasks and RDS all bill while they exist, whether anyone uses them or not.

- Estimate the monthly cost in the AWS Pricing Calculator and write it in `COST.md` before applying
- Keep the environment up only while you work, and `terraform destroy` at the end of each session (keep the ECR images and remote state)
- Check the Billing page and Cost Explorer daily this week

Your $100 is enough for this week if you tear down every session. It isn't if you leave everything running.

## Setup

- Your Week 10 Terraform modules, Week 4's CI and ECR setup with OIDC, Week 5's Parameter Store secrets
- The Week 8 job board container and the Week 9 worker using SQS
- OpenTelemetry SDKs for Node, a free Sentry account (or another error tracker's free tier)

## How the week flows

```
1 Containers on ECS Fargate (start here) ─► 2 Load balancer and health checks ─► 3 Safe deploys and rollback
                                                                                         │
                                         4 Continuous deployment from GitHub ◄───────────┘
                                                        │
5 Logs, metrics and alarms ─► 6 Traces across services ─► 7 Incident drill and postmortem
8 Cost review (core, short)
9 Autoscaling (stretch)
10 Protecting the edge: WAF and HTTPS on a real domain (stretch)
Frontend side: alongside 5-7.
```

**Core:** 1-8 and the frontend side. **Stretch:** 9 and 10.

---

## 1. Containers on ECS Fargate (core, start here)

**Understand:** ECS runs your containers. A task definition says what to run (image, CPU, memory, environment, secrets, logging); a service keeps a number of tasks running and replaces failed ones. Fargate means AWS manages the servers underneath.

**Build** as a new Terraform module:

- An ECS cluster, task definitions for the web app and the worker, and a service for each
- Tasks in private subnets with no public IPs, reaching ECR, CloudWatch, SQS and Parameter Store through VPC endpoints (still no NAT gateway; record the reasoning and cost)
- Secrets injected from Parameter Store through the task definition's `secrets` section, not plain environment variables
- Separate IAM roles: the task execution role (pull images, read secrets, write logs) and the task role (what your code may do: send and receive on its queues, nothing else)
- Logs sent to CloudWatch Logs with a retention period set

**Junior trap:** tasks with public IPs, one IAM role with broad permissions shared by everything, secrets as plain environment variables, logs kept forever.

**Why it bites:** public tasks are exposed directly to the internet. One shared broad role means a bug in the worker can do anything the web app can. Plain environment variables are visible to anyone who can read the task definition. Unlimited log retention quietly grows your bill.

**Senior way:** private tasks, a role per service with least privilege, secrets from a store, and log retention chosen on purpose.

**Break it:** remove the worker's permission to receive from SQS, deploy, and find the error in the logs. Restore it.

## 2. Load balancer and health checks (core)

**Build:**

- An Application Load Balancer in the public subnets, forwarding to the web service's tasks
- A health check endpoint that checks what matters (can the app reach the database?) without being so strict that a brief database blip restarts everything
- Separate liveness from readiness in your thinking: "the process is alive" vs "it's ready for traffic"
- Graceful shutdown on `SIGTERM` (Week 2) combined with the load balancer's deregistration delay, so in-flight requests finish during deploys

**Junior trap:** a health check that returns 200 no matter what, or one that checks every dependency and fails the whole service when one is slow.

**Why it bites:** the first keeps sending traffic to broken tasks. The second turns a slow dependency into a full outage as healthy tasks are killed in a loop.

**Break it:** make the health check fail for one task and watch the load balancer stop sending it traffic and ECS replace it.

## 3. Safe deploys and rollback (core)

**Understand:** a deploy replaces running tasks with new ones. Done well, users never notice, and a bad version rolls back on its own.

**Build:**

- Rolling deployments with the ECS deployment circuit breaker and automatic rollback turned on
- Images tagged with the git commit SHA (Week 4), so you always know exactly what's running
- Database migrations as a separate one-off ECS task that runs before the new version deploys, written expand-and-contract (Week 3) so old and new code both work during the deploy
- A deliberately broken release (crashes on start) that rolls back automatically, and one that starts fine but returns errors, which needs an alarm-based or manual rollback

**Junior trap:** deploying `latest`, running migrations on app startup in every task, migrations that break the old code still running during the deploy.

**Why it bites:** with `latest` you can't tell what's running or roll back to a known version. Migrations running in every task at once fight each other. Breaking migrations cause errors for the whole length of the deploy.

**Senior way:** immutable versions, migrations as their own step and always backward compatible, automatic rollback, and a practiced manual rollback.

Look up the current ECS options for blue/green deployments and record in `DECISIONS.md` whether you'd use them here.

## 4. Continuous deployment from GitHub (core)

**Build:** extend Week 4's workflow so that merging to `main` (for this week's folder):

1. runs the tests
2. builds and pushes images to ECR, tagged with the commit SHA
3. runs the migration task and waits for it to succeed
4. updates the ECS services and waits until they're stable
5. stops at the first failure, with a clear message

Use OIDC with a role allowed to do only these steps. Require a manual approval (a GitHub environment with a required reviewer) before production steps, even though the only reviewer is you.

**Junior trap:** deploying from your laptop, or a pipeline with admin credentials.

## 5. Logs, metrics and alarms (core)

**Understand:** logs tell you what happened, metrics tell you how much and how often, alarms tell you when to look.

**Build:**

- Structured JSON logs with a request ID on every line (Week 1), queryable with CloudWatch Logs Insights
- Saved queries: errors in the last hour grouped by route, slowest requests, one request's full story by ID
- A CloudWatch dashboard: request count, error rate, p95 latency (from the load balancer), CPU and memory per service, SQS queue depth and age of oldest message, dead-letter queue size, database connections and CPU
- Alarms that email you (through SNS) for: error rate above a threshold, p95 latency above your target, messages in the dead-letter queue, oldest queue message too old, database CPU high
- Write a simple service level objective in `PERF.md` (for example, 99.5% of requests succeed in under 500 ms over 7 days) and which alarms protect it

**Junior trap:** `console.log` strings with no structure, no alarms ("I'll check the dashboard"), or alarms on everything so they're all ignored.

**Why it bites:** unstructured logs can't be searched when it matters. Without alarms, users are your monitoring. Too many alarms train you to ignore them, including the real one.

**Senior way:** structured logs, a small number of alarms tied to user-visible symptoms (errors, latency, stuck work), and dashboards for investigation.

## 6. Traces across services (core)

**Understand:** a trace follows one request through every service it touches, showing where the time went. It's what turns "the site is slow" into "the worker's call to the database is slow."

**Build:**

- OpenTelemetry in the web app and the worker, with automatic instrumentation for HTTP and Postgres
- Pass trace context through SQS messages, so one trace shows the web request, the queued message and the worker processing it
- Send traces to AWS X-Ray or a free tier of a hosted tracing tool, and record which you chose and why
- Find the slowest request in a trace and explain every span

**Junior trap:** each service with its own logs and no way to connect them.

**Why it bites:** debugging anything that crosses a service boundary becomes guesswork.

## 7. Incident drill and postmortem (core)

**Understand:** incidents are inevitable; what separates teams is how quickly they notice, how calmly they respond, and whether they learn.

**Build:** run a game day. Write three failures on paper, pick one at random (or ask stream chat), and inject it without looking at the details again:

- a bad deploy that returns errors on one route
- database connection exhaustion (lower the max connections, raise the app's pool size)
- a poison message that sends every worker into a crash loop
- a slow query introduced by a dropped index

Then respond as on-call: notice it from an alarm (not from knowing what you broke), find it from dashboards, logs and traces, mitigate first (roll back, scale, pause the worker), fix properly second.

Write `POSTMORTEM.md`, blameless: timeline, impact, how it was detected, root cause, what went well, what didn't, and action items with owners. Turn one action item into a real improvement before the week ends (a new alarm, a better health check, a test).

**Junior trap:** jump straight to fixing the root cause while users are still affected, or skip the write-up once it works again.

**Senior way:** mitigate, then fix, then learn, and make the same incident less likely or easier to notice next time.

## 8. Cost review (core, short)

Use Cost Explorer, filtered by your tags, to see what this week actually cost per service. Compare with your estimate in `COST.md`. List the three biggest costs and how you'd cut each for a real low-traffic startup (one smaller task, a scheduled shutdown for dev, a cheaper database option, a different platform altogether). Then destroy the environment.

## 9. Autoscaling (stretch)

Add target-tracking autoscaling for the web service on CPU or request count, and for the worker on queue depth. Load test with k6 (Week 6) and watch tasks scale out and back in. Record how long scaling takes and what users experience meanwhile.

## 10. Protecting the edge (stretch)

If you have a domain, add HTTPS with an ACM certificate on the load balancer and a Route 53 record. Add AWS WAF with a rate-based rule and the AWS managed common rule set, and check that your own k6 test trips it. Check WAF pricing first; remove it after testing.

---

## Frontend side (core)

- **Error tracking in the browser:** Sentry (or similar) in the Next.js app, with source maps uploaded in CI so stack traces show your real code, and releases tagged with the commit SHA
- **Link frontend errors to backend traces:** include the trace or request ID in error reports, and show it on error screens ("Error reference: abc123") so a user's report leads straight to the logs
- **Graceful degradation:** if the saved-jobs service fails, the rest of the page still works and that section explains what's wrong; failed requests retry with backoff; a clear maintenance page when the whole backend is down
- **Release safety:** a deploy shouldn't break users who have the old version open. Handle "new version available, please refresh" when assets from the old version are gone.

**Junior trap:** a white screen when one API call fails, error messages like "Something went wrong" with no way to trace them.

## Real codebase task

Pick one: the OpenTelemetry JavaScript SDK, an AWS GitHub Action (`aws-actions/amazon-ecs-deploy-task-definition`), or the Sentry JavaScript SDK.

1. Find how one feature you used works inside (for OpenTelemetry: how trace context is injected into outgoing HTTP headers).
2. Find an open issue with a clear reproduction, reproduce it, and write up the cause, as a comment or a pull request.

## Weekly threads

- **Tests:** smoke tests that run after each deploy and fail the pipeline if the live site is broken.
- **Numbers:** deploy time, time from injected failure to alarm, time to mitigate, actual cost vs estimate.
- **Decision:** health check design, X-Ray vs another tracing tool, how you'd run this on a startup budget.

## Done when you can

**Do:**

- [ ] Merge a change and watch it test, build, migrate and deploy with no manual steps besides approval
- [ ] Ship a broken release and watch it roll back
- [ ] Follow one request from the browser through the web app, SQS and the worker in a single trace
- [ ] Get an alarm email for an injected failure, and mitigate it from the dashboards alone
- [ ] Show the postmortem and the improvement that came from it
- [ ] Show the week's actual cost and destroy the environment

**Explain, out loud:**

- [ ] Task definition vs service in ECS, and the two IAM roles a task uses
- [ ] What makes a good health check
- [ ] How you deploy with zero downtime when the database schema changes
- [ ] The difference between logs, metrics and traces, and when you reach for each
- [ ] Which alarms you'd set for a new service and why so few
- [ ] What a blameless postmortem is and why it matters

## Out of scope this week

Kubernetes and EKS, multi-region setups, service meshes, building your own monitoring stack (Prometheus and Grafana self-hosted; mention them in decisions only).

## Streams this week

Concept stream ideas, pick 2-3:

- Deploying a full stack app to AWS with zero downtime, and rolling back a broken release
- Live incident drill: chat breaks production, I fix it
- Logs, metrics and traces: finding a slow request across three services
- What this whole setup actually cost, and how to make it cheaper

Teaching approaches you could try: start with a broken production system and debug it on screen before explaining the tools; or draw the request path and attach each observability tool to the part it watches.

Portfolio video candidate: "Running a full stack app in production on AWS: deploys, monitoring and a live incident."

## Interview questions for the tutor to use

- How do you deploy without downtime?
- How do you roll back a bad deploy? What about a bad migration?
- What would you monitor for a new web service? What would page you at night?
- Walk me through how you'd debug a sudden spike in errors in production.
- What's distributed tracing, and when is it worth it?
- How do you keep a startup's AWS bill under control?

## Design question

Design the deployment process for a service with a web app, background workers and a shared database, where users must never see downtime and any release can be rolled back within five minutes. Include database migrations, feature flags, and what happens when a release is fine for most users but broken for some.