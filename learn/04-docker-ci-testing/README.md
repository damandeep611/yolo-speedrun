# Week 4: Docker, CI and testing as a safety net

## Mission

Containerize a full stack app properly, and build a pipeline that refuses to ship broken code: small images, one-command local setup, tests you trust, and CI that tests, builds and pushes on every change.

Junior engineers treat tests and Docker as chores to get through. Senior engineers treat them as the reason they can change code quickly without fear, especially code someone else, or an AI, wrote.

## What you'll have at the end

- Your Week 3 store app (API, admin frontend, Postgres) running with one `docker compose up`
- Small, cached, non-root production images for the API and the frontend
- Unit, integration and end-to-end tests, with a clear reason for each layer
- A GitHub Actions pipeline that lints, type-checks, tests, builds and pushes an image to Amazon ECR, with a green badge
- The ability to explain each concept below in 60-90 seconds

Using Week 3's app keeps the focus on Docker, CI and testing instead of new features. If Week 3 isn't finished, use Week 2's booking app instead.

## Setup

- Docker with Compose v2 (`docker compose`, not the old `docker-compose`). On WSL, use Docker Desktop's WSL integration or Docker Engine installed inside WSL, and keep the project inside the WSL filesystem (not under `/mnt/c`) or file watching and builds get slow.
- `dive` for exploring image layers (optional but very useful)
- Vitest, `@testing-library/react`, `@testcontainers/postgresql`, MSW, Playwright
- An AWS budget alert, before the ECR part

**This week's monorepo detail:** your repo is `yolo-speedrun`, and this week lives in `learn/04-docker-ci-testing/`. GitHub Actions workflows must live in the repo-root `.github/workflows/`, so the workflow you write uses `paths:` filters and `working-directory:` to run only for this week's folder. That's a real-world monorepo skill, not a workaround.

## How the week flows

```
1 Docker mental model ─► 2 Production Dockerfiles ─► 3 Compose for local dev
                                                            │
4 Testing strategy ─► 5 Integration tests on real Postgres ─┤
                      Frontend side: component + E2E tests ─┤
                                                            ▼
                                              6 CI pipeline (GitHub Actions)
                                                            │
                                   7 Push to ECR with OIDC  (stretch)
8 Git beyond basics: practice all week, finish with the bisect drill
9 Image security scanning (stretch)
```

**Core:** 1-6, 8 and the frontend side. **Stretch:** 7 and 9.

---

## 1. Docker mental model (core, start here)

**Understand:** an image is a stack of read-only layers built from a Dockerfile; a container is a running process with a writable layer on top, its own filesystem view and network. It's not a virtual machine: it shares your kernel.

**Build:** explore before you write anything.

- `docker run --rm -it node:22-slim bash`: look around, check the user, check what's installed
- `docker history node:22-slim` and `dive node:22-slim`: see the layers and their sizes
- Run two containers from the same image, change a file in one, and show the other is unaffected
- Put two containers on a user-defined network and reach one from the other by name

**Junior trap:** think of containers as lightweight VMs, or that changes made inside a running container persist.

**Why it bites:** people SSH-style "fix" things inside a container and lose them on restart, or expect `localhost` to mean the same thing inside and outside a container.

**Senior way:** containers are disposable processes; everything that matters is in the image (code and dependencies) or outside it (volumes for data, environment for config).

**Break it:** from inside the API container, try to connect to Postgres at `localhost:5432` and explain why it fails. Then fix it with the service name.

## 2. Production Dockerfiles (core)

**Understand:** layer order decides what gets cached, and the final image should contain only what's needed to run.

**Build:**

- **API:** a multi-stage Dockerfile: a `deps` stage (`npm ci` with only `package.json` and the lockfile copied first), a `build` stage (compile TypeScript), and a `runtime` stage with production dependencies and compiled output only, running as the non-root `node` user, with `CMD ["node", "dist/server.js"]`.
- **Frontend:** build the Vite app in one stage, serve the static files from `nginx:alpine` in the final stage, with a config that sends unknown paths to `index.html` (so React Router deep links work).
- A `.dockerignore` (`node_modules`, `.git`, `.env*`, test output).
- Record the image sizes and the rebuild time after changing one source file, for your first naive version and your final version.

**Junior trap:** a single-stage `FROM node`, `COPY . .` before `npm install`, running as root, `CMD ["npm", "start"]`, secrets copied into the image.

**Why it bites:** every code change reinstalls all dependencies (slow builds). Images carry compilers and dev dependencies (huge, larger attack surface). `npm start` doesn't pass `SIGTERM` along properly, so your Week 2 graceful shutdown never runs and deploys cut requests off. Anything copied into a layer, including a `.env`, stays in the image forever, even if a later step deletes it.

**Senior way:** dependency manifests first for caching, multi-stage builds, slim base images, non-root user, `node` as the direct process (or `--init` / tini), secrets passed at runtime, never baked in.

**Shortcut is fine when:** local experiments and throwaway tools. Production images deserve the care.

**Break it:** build an image with a `.env` copied in and deleted in a later layer, then find the secret with `docker history` or `dive`. Then send `docker stop` to the `npm start` version and the `node` version, and compare how long each takes to stop and whether your shutdown log appears.

**Reps:** write the API Dockerfile again from a blank file without looking.

## 3. Compose for local development (core)

**Build:** `compose.yaml` with `db`, `api` and `web`:

- Postgres with a named volume and a `healthcheck` using `pg_isready`
- `api` with `depends_on: db: condition: service_healthy`, its own healthcheck endpoint (`GET /health`), and config from environment variables (with a committed `.env.example`, never the real `.env`)
- A migration step that runs before the API starts (a one-off service, or the API's start script)
- Development mode with live reload, using Compose `develop: watch` or a bind mount, kept separate from the production-like setup (an override file or profiles)
- `docker compose up` on a fresh clone gets the whole app running with seeded data

**Junior trap:** `depends_on` without a health condition, `sleep 10` in a start script, passwords hard-coded in `compose.yaml`, one setup trying to be both dev and prod.

**Why it bites:** the API starts before Postgres is ready and crashes, but only sometimes. Hard-coded secrets get committed. Dev conveniences (bind mounts, debug ports) leak into what you think is production.

**Senior way:** health-based startup order, config from environment, separate dev and prod concerns, and a setup a new teammate can run in one command.

**Break it:** remove the health condition and restart everything ten times; count how often the API crashes. Delete the volume and confirm the data is gone, then explain where it lived.

**Read real code:** read the `docker-compose.yml` and Dockerfiles of a large open-source app (Immich, Plausible or Cal.com). Find two things they do that you didn't, and decide whether you should.

## 4. Testing strategy (core)

**Understand:** each kind of test buys a different kind of confidence at a different cost. The goal is confidence to change code, not a coverage number.

**Build:** write `TESTING.md` first, deciding for this app:

- what gets **unit** tests (pure logic: price calculation, validation, the CSV transform)
- what gets **integration** tests (API plus a real database: endpoints, constraints, transactions)
- what gets **end-to-end** tests (a couple of critical user journeys in a real browser)
- what you deliberately won't test, and why

Then write unit tests with Vitest for the pure logic.

**Junior trap:** mock everything, including the database, test implementation details, or chase 100% coverage.

**Why it bites:** tests that mock the database pass while the real query is broken. Tests tied to implementation details break on every refactor, so people stop trusting and running them. Coverage targets produce tests that assert nothing useful.

**Senior way:** test behavior through the public surface, use real dependencies where they're cheap (Postgres in a container is cheap now), and keep end-to-end tests few and focused on what would hurt most if it broke.

**Shortcut is fine when:** a prototype that might be thrown away next week. Even then, one end-to-end smoke test is worth it.

## 5. Integration tests on real Postgres (core)

**Build:**

- Use Testcontainers (`@testcontainers/postgresql`) to start a real Postgres for the test run, and run your migrations against it
- Test the API through Fastify's `inject` (no real network needed): happy paths, every error type, constraint violations, and your Week 3 concurrency fix
- Isolate tests from each other: wrap each test in a transaction you roll back, or truncate tables between tests. Record which you chose and why in `DECISIONS.md`.

**Junior trap:** tests sharing one database and depending on run order, or hitting your local dev database.

**Why it bites:** tests pass alone and fail together (or the opposite), and someone's dev data gets wiped.

**Break it:** make one test depend on data another test creates, run them in a different order (`--sequence.shuffle`), and watch it fail. Fix the isolation.

**Reps:** write one new endpoint test from scratch without looking at the others.

## 6. CI pipeline with GitHub Actions (core)

**Build:** `.github/workflows/w04-ci.yml` at the repo root:

- triggers on pull requests and pushes to `main`, filtered with `paths: ['learn/04-docker-ci-testing/**']`
- `defaults: run: working-directory: learn/04-docker-ci-testing/...`
- jobs: lint and type-check, unit plus integration tests (Testcontainers works on GitHub's Ubuntu runners), frontend tests, Playwright end-to-end against the Compose stack, and an image build with `docker/build-push-action` using the GitHub Actions cache
- dependency caching for npm, and jobs running in parallel where they can
- upload the Playwright report as an artifact when tests fail
- a status badge for the workflow, added to the repo-root README (this brief stays read-only)
- turn on branch protection for `main` requiring these checks to pass

**Junior trap:** one giant job that does everything in order, no caching, no path filters, secrets pasted into the workflow file, and "re-run until green" for flaky tests.

**Why it bites:** slow pipelines get skipped or ignored. In a monorepo, every change anywhere runs everything. Secrets in YAML are leaked the moment the repo is public. Flaky tests train everyone to ignore red builds, which defeats the point.

**Senior way:** fast feedback first (lint and unit tests in seconds), parallel jobs, caching, scoped triggers, secrets from GitHub's secret store or, better, short-lived credentials (concept 7), and flaky tests treated as bugs.

**Break it:** push a commit with a type error, one with a failing test, and one with a broken Dockerfile, each on its own branch with a pull request. Confirm each is blocked from merging.

**Read real code:** read the CI workflow of a large open-source project (Next.js, Fastify or Immich). Find how they scope jobs, cache, and handle many packages in one repo.

## 7. Push images to ECR with OIDC (stretch)

**Build:**

- Create an ECR repository and a lifecycle policy that keeps only the last 5 images
- Set up GitHub's OIDC provider in AWS IAM and a role that this one repository (and only the `main` branch) can assume, with permission to push only to that one ECR repository
- In the workflow, use `aws-actions/configure-aws-credentials` with the role (no access keys stored anywhere) and `aws-actions/amazon-ecr-login`, then push images tagged with the git commit SHA

**Junior trap:** create an IAM user with admin rights, paste its access keys into GitHub secrets, tag everything `latest`.

**Why it bites:** long-lived admin keys are the classic way AWS accounts get compromised and run up huge bills. `latest` makes it impossible to know what's actually deployed or to roll back.

**Senior way:** short-lived credentials via OIDC, least-privilege roles scoped to one repository and branch, immutable tags tied to commits.

**Cost:** ECR storage for a few small images is cheap, and the lifecycle policy keeps it that way. Delete the repository at the end of the week if you won't use it in Week 11.

## 8. Git beyond basics (core, practice all week)

**Build, as you work:**

- Clean up a messy branch before opening a pull request with `git rebase -i` (squash fixups, reword messages)
- Recover a "lost" commit after a bad reset using `git reflog`
- The bisect drill: on a practice branch, make 20 small commits where one silently breaks a test. Then find it with `git bisect run npm test` without reading the commits.
- Write one pull request description the way you'd want to read it: what changed, why, how it was tested

**Junior trap:** `git push --force` to a shared branch, giant "fix stuff" commits, fear of rebasing so everything becomes merge noise.

**Senior way:** small, meaningful commits, history cleaned before review (never after others build on it), `--force-with-lease` when you must, and bisect when "it worked last week."

## 9. Image security scanning (stretch)

Scan both images with Trivy, locally and as a CI step. Compare the vulnerability count of `node:22` vs `node:22-slim` vs your final image. Decide what severity should fail the build, and record it in `DECISIONS.md`.

---

## Frontend side (core)

- **Component tests** with Vitest and Testing Library for the admin table: filters update the URL, loading and error states render, the empty state shows. Query by role and label (what a user sees), not by class names or component internals.
- **Network mocking** with MSW, so component tests exercise real fetch code against fake responses, including errors and slow responses.
- **One accessibility check:** use `getByRole` everywhere; if something can't be found by role, that's an accessibility bug to fix, not a test to work around.
- **Playwright end-to-end:** one critical journey (open the admin, filter, scroll to load more, open an order) running against the real Compose stack, locally and in CI.

**Junior trap:** snapshot tests of whole components, and selecting elements by CSS classes or test IDs everywhere.

## Real codebase task

Pick one: `testcontainers-node`, `vitest`, `msw` or a Docker official image repository (for example `docker-library/postgres` or `nodejs/docker-node`).

1. Find how one feature you used this week works inside (for Testcontainers: how it waits until Postgres is actually ready).
2. Find an open issue with a clear reproduction, reproduce it, and write up the cause, as a comment or a pull request.

## Weekly threads

- **Tests:** this whole week, plus making sure Weeks 2-3 code is covered by the new pipeline if you have time.
- **Numbers:** image size and rebuild time before and after, pipeline duration before and after caching, test suite runtime.
- **Decision:** test isolation approach, base image choice, or what severity fails a security scan.

## Done when you can

**Do:**

- [ ] Clone the repo fresh and run the whole app with one `docker compose up`
- [ ] Show your final API image size, layers, non-root user and clean shutdown
- [ ] Run unit, integration and end-to-end tests locally, all green
- [ ] Open a pull request that CI blocks, then one it lets through
- [ ] Find a breaking commit with `git bisect run`, and recover a lost commit with `reflog`

**Explain, out loud:**

- [ ] The difference between an image and a container, and why a container isn't a VM
- [ ] Why the order of lines in a Dockerfile changes build speed
- [ ] Why a deleted secret can still be inside an image
- [ ] What you unit test, integration test and end-to-end test, and why
- [ ] Why mocking the database can make tests lie
- [ ] Why OIDC is safer than access keys in CI

## Out of scope this week

Kubernetes, deploying the containers anywhere (Week 11), Terraform (Week 10), performance and load testing (Week 6), new app features.

## Streams this week

Concept stream ideas, pick 2-3:

- From a 1.2 GB image to under 200 MB: Dockerfiles done properly
- Why your tests lie: mocks vs a real database
- A CI pipeline that says no: building it live
- `git bisect`: finding the commit that broke everything in 2 minutes

Teaching approaches you could try: show a broken build or a leaked secret first and work backwards; or draw the image layers as a stack and show exactly which ones a change invalidates.

Portfolio video candidate: "Dockerizing a full stack app properly, from scratch: images, Compose, tests and CI."

## Interview questions for the tutor to use

- What's the difference between an image and a container?
- How do you make Docker builds fast and images small?
- How would you handle secrets in Docker and in CI?
- What's your testing strategy for a typical web app? What do you not test?
- A test passes locally and fails in CI. How do you investigate?
- How would you find which commit introduced a bug?

## Design question

A team of five engineers ships to production several times a day. Design their environments (local, preview, staging, production), how code moves between them, and what has to pass before each step. Where do database migrations run, and what happens if one fails halfway?