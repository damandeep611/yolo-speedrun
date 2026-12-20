# Week 8: Next.js and server state

## Mission

Build a developer job board in Next.js where every rendering, data-fetching and caching choice is deliberate, defended and measured, and move client-side server state onto TanStack Query.

The junior Next.js developer adds `"use client"` until errors stop and doesn't know why the data is stale. The senior one knows where each piece of code runs, what gets sent to the browser, what's cached and for how long, and can prove the result in Web Vitals.

## What you'll have at the end

- `jobboard/`: a Next.js App Router app with job listings, search, company pages, job detail pages, and saved jobs for signed-in users
- One page built four ways (client, server-rendered, static, revalidated), with measurements
- Week 3's admin table refactored onto TanStack Query, with the hand-written fetching code deleted
- `PERF.md` with Web Vitals before and after, and an accessibility check passing
- The app running in a production Docker container
- The ability to explain each concept below in 60-90 seconds

## Setup

- The current Next.js major version with the App Router and TypeScript
- Postgres (from your Compose setup) with Drizzle or plain `pg`, seeded with 50,000 fake jobs and 2,000 companies
- TanStack Query, Zod, Playwright with `@axe-core/playwright`

**A warning about versions:** Next.js's caching and some APIs changed significantly between versions 14, 15 and 16, and blog posts and AI answers often mix them up. For anything about caching, revalidation or request-time APIs, check the official docs for the version you installed (`npx next --version`), and treat older articles as history. The tutor should flag when advice might be version-specific.

## How the week flows

```
1 One page, four ways (start here)
        │
        └─► 2 Server vs Client Components ─► 3 Data fetching, streaming and caching ─► 4 Mutations
                                                                                          │
                5 TanStack Query for client server state ◄────────────────────────────────┘
                6 Web Vitals and performance
                7 Accessibility
                8 Run Next.js in a container
                9 Self-host vs a platform (stretch)
               10 Request interception and edge logic (stretch)
```

**Core:** 1-8. **Stretch:** 9 and 10.

---

## 1. One page, four ways (core, start here)

**Understand:** where and when HTML is produced decides how fast the first view is, how fresh the data is, and how much work the server does per request.

**Build:** the job detail page, `/jobs/[id]`, four times under separate routes:

- **Client-rendered:** an empty shell; the browser fetches the job from an API route and renders it
- **Server-rendered on every request:** the server fetches and renders each time
- **Static:** generated at build time for the 100 newest jobs
- **Revalidated:** static, but regenerated in the background after a set interval or when the job changes

For each, measure with Lighthouse (throttled) and the Network tab: time to first byte, Largest Contentful Paint, how much JavaScript was sent, and what a search engine crawler sees with JavaScript disabled. Record all of it in `PERF.md`, and record which approach you'd ship for each page type in `DECISIONS.md`.

**Junior trap:** one strategy for everything, usually client-rendering because it's familiar, or server-rendering everything because "SSR is faster."

**Why it bites:** client-rendered job pages are slow to show and weak for search. Server-rendering pages that rarely change wastes server time on every request.

**Senior way:** match the strategy to each page's data: how often it changes, whether it's personal, and whether search engines need it.

**Shortcut is fine when:** a logged-in dashboard nobody needs to find through search can be mostly client-rendered, and that's often simplest.

## 2. Server vs Client Components (core)

**Understand:** Server Components run only on the server and send rendered output, not their code, to the browser. Client Components are regular React components that also run in the browser. `"use client"` marks the boundary where the server tree hands off to client code.

**Build:**

- Job listing and job detail as Server Components that query the database directly
- Only the interactive parts as Client Components: the search box, the "save job" button, the filter panel
- Pass a Server Component into a Client Component as `children` (for example, a client-side collapsible section wrapping server-rendered content)
- Put database and secret-handling code in modules importing `server-only`, and confirm that importing one from a client file fails the build
- Compare the JavaScript sent to the browser before and after moving `"use client"` down from the page to the leaves

**Junior trap:** `"use client"` at the top of every page, passing whole database rows (including fields the UI doesn't need) as props to Client Components, importing server code into client files.

**Why it bites:** the whole page and its dependencies ship to the browser as JavaScript. Everything passed to a Client Component is serialized into the page, so private fields leak to anyone who views the source.

**Senior way:** server by default, client at the leaves where interactivity is needed, only the needed fields passed across, and `server-only` guarding secrets.

**Break it:** pass a full user row (with an email and a password hash field) into a Client Component, then find it in the page source. Fix it.

## 3. Data fetching, streaming and caching (core)

**Understand:** in the App Router, Server Components fetch their own data. How you arrange those fetches decides whether the page waits for them one after another, and the caching layers decide whether they run at all.

**Build:**

- **Waterfall vs parallel:** the company page needs company info, its open jobs and its stats. Fetch them one after another, then in parallel, and measure the difference.
- **Streaming:** wrap the slow stats section in `Suspense` with a skeleton (and add a `loading.tsx`) so the rest of the page appears immediately
- **Caching and revalidation:** using your version's documented APIs, cache the company page, then invalidate it when a company edits its profile. Note which layers you used and what each one caches.
- **Errors:** an `error.tsx` boundary and a `not-found.tsx` for missing jobs
- Draw where each cache sits and what clears it, in Excalidraw

**Junior trap:** fetches in sequence by accident, a whole page that waits for its slowest query, `export const dynamic = 'force-dynamic'` everywhere because "the data was stale."

**Why it bites:** each awaited fetch adds its full latency to the page. Turning caching off everywhere hides the misunderstanding and makes every page slow.

**Senior way:** parallel fetches, streaming for slow parts, caching chosen per piece of data, with clear invalidation on writes.

**Break it:** update a job in the database directly and find every place the old version is still shown. Explain which cache is responsible for each.

## 4. Mutations: Server Actions vs Route Handlers vs a separate API (core)

**Understand:** Next.js gives you several ways to change data. Server Actions are functions the browser can call over HTTP, which means each one is a public endpoint.

**Build:**

- "Save job" and "post a job" as Server Actions with Zod validation, an authentication check inside the action, and cache invalidation afterwards
- A Route Handler (`app/api/jobs/route.ts`) for a public JSON feed of jobs that other sites could use
- Compare with calling a separate Fastify API (like Week 2's) from Next.js, and record in `DECISIONS.md` when you'd use each

**Junior trap:** Server Actions with no auth check ("only my button calls it"), no input validation, putting all backend logic inside Next.js by default.

**Why it bites:** anyone can call a Server Action directly with crafted input, exactly like any API route. Backend logic trapped inside a Next.js app can't be reused by a mobile app or a worker.

**Senior way:** treat every action as a public endpoint (validate, authenticate, authorize), and keep core business logic in plain modules that Server Actions, Route Handlers or a separate service can all call.

**Break it:** call your "post a job" Server Action without being signed in, using the request you copy from the Network tab. Confirm it's rejected.

## 5. TanStack Query for client server state (core)

**Understand:** server state (data that lives on a server) has problems normal React state doesn't: caching, deduplication, staleness, refetching, and keeping several components in sync. TanStack Query handles them.

**Build:**

- **Refactor Week 3's admin table** onto TanStack Query: query keys that include filters, `useInfiniteQuery` for cursor pagination, `placeholderData` to keep showing old results while new ones load. Delete the hand-written fetching code and count the lines removed.
- **In the job board:** the saved-jobs list and "save" button with `useMutation`, an optimistic update, rollback on error, and invalidation on success
- Understand and set `staleTime` vs `gcTime` deliberately, and explain the difference
- Prefetch on the server and hydrate on the client for one page, so the client starts with data instead of a spinner
- Open the TanStack Query Devtools and watch queries go fresh, stale and inactive

**Junior trap:** `staleTime: 0` everywhere without knowing it, query keys that don't include all inputs, copying query data into `useState`, using TanStack Query for state that isn't from a server.

**Why it bites:** missing inputs in keys show the wrong cached data (page 1's results on page 2). Copied data goes stale and drifts. Default settings refetch more than you expect.

**Senior way:** keys describe the request exactly, staleness is chosen per kind of data, mutations invalidate precisely, and optimistic updates always have a rollback.

**When to use it with Server Components:** Server Components cover initial page data well. TanStack Query earns its place for highly interactive client-side data: infinite lists, optimistic updates, polling, data shared across many client components. Record where you drew the line.

**Read real code:** in the TanStack Query repo, follow `useQuery` into `QueryObserver` and `QueryCache`. Find where a query decides it's stale.

## 6. Web Vitals and performance (core)

**Understand:** Core Web Vitals measure what users feel: Largest Contentful Paint (how fast the main content shows), Interaction to Next Paint (how fast the page responds to input) and Cumulative Layout Shift (how much things jump around).

**Build:**

- Measure the job listing and job detail pages in the lab (Lighthouse, throttled) and in "the field" by logging real measurements with Next.js's Web Vitals reporting
- Fix what you find, with numbers for each fix:
    - LCP: `next/image` with correct `sizes` and priority on the main image, fonts with `next/font`
    - CLS: reserved space for images, skeletons the same size as the real content
    - INP: move heavy work out of event handlers, use transitions for non-urgent updates in the search box
    - JavaScript size: check the bundle and remove what you don't need

**Junior trap:** optimizing only for the Lighthouse score, or testing only on a fast laptop and connection.

**Why it bites:** users on mid-range phones and slower networks have a very different experience, and that's who most of your traffic may be.

**Senior way:** measure on throttled settings and from real users, fix the worst metric first, and keep numbers for every change.

## 7. Accessibility (core)

**Build:**

- Semantic structure: one `h1` per page, landmarks (`header`, `nav`, `main`), lists for lists, buttons for actions and links for navigation
- Full keyboard use: every interactive element reachable and usable, visible focus styles, no keyboard traps
- Focus management: after a client-side navigation or opening a dialog, focus goes somewhere sensible
- Labels and descriptions for every form field (Week 5's rules), and alt text that describes images meaningfully (or empty alt for decorative ones)
- Automated checks with `@axe-core/playwright` in your end-to-end tests, run in CI
- Try the whole "search, open job, save it" journey with only a keyboard, and then with a screen reader for five minutes (NVDA on Windows is free)

**Junior trap:** `div` with `onClick` as a button, removing focus outlines because they look ugly, treating automated checks as complete.

**Why it bites:** keyboard and screen reader users can't use the site at all, and accessibility requirements are legal obligations in many markets, including the EU.

**Senior way:** semantic HTML first, automated checks in CI, and a quick manual keyboard pass on every new feature.

## 8. Run Next.js in a container (core)

**Build:**

- Set `output: 'standalone'` and write a multi-stage Dockerfile that runs the standalone server as a non-root user (Week 4's rules)
- Configuration from environment variables at runtime, and understand which variables are baked in at build time (the ones exposed to the browser)
- Add the app to your Compose setup and confirm caching and revalidation still behave as expected inside the container
- Record the image size

**Junior trap:** a dev server (`next dev`) in production, or the full `node_modules` copied into the image.

**Why it bites:** the dev server is slow and isn't built for production. Full dependencies make images huge.

## 9. Self-host vs a platform (stretch)

Deploy the same app to Vercel's free tier and compare with your container: setup time, what you get for free (preview deployments, image optimization, edge caching), what you'd pay at scale, and what changes when you self-host (caching across multiple instances, image optimization, revalidation). Record when you'd choose each in `DECISIONS.md`.

## 10. Request interception and edge logic (stretch)

Use Next.js's request interception file (called `middleware` in older versions and renamed in newer ones; check your version's docs) to redirect signed-out users from saved jobs, and add a simple geolocation or A/B header. Explain why it shouldn't be your only authorization check.

---

## Real codebase task

**Next.js** itself is the ideal "40,000 unfamiliar lines" exercise.

1. Find where `revalidatePath` (or your version's equivalent) is implemented and follow what it actually marks as stale. Ignore everything else in the repo.
2. Alternatively, in TanStack Query, find an open issue with a clear reproduction, reproduce it, and write up the cause, as a comment or a pull request.

## Weekly threads

- **Tests:** Playwright journeys with axe checks, Server Action validation and auth tests, an optimistic update rollback test.
- **Numbers:** the four-ways comparison, Web Vitals before and after, JavaScript sent before and after moving `"use client"` down, lines deleted in the TanStack Query refactor.
- **Decision:** rendering strategy per page type, Server Actions vs separate API, where TanStack Query is worth it alongside Server Components.

## Done when you can

**Do:**

- [ ] Show the four versions of the job page and their measurements
- [ ] Show the JavaScript sent before and after moving client boundaries to the leaves
- [ ] Show a page streaming its slow section, and an update invalidating exactly the right cache
- [ ] Show a Server Action rejecting an unauthenticated direct call
- [ ] Show the admin table on TanStack Query and the saved-jobs optimistic update rolling back on error
- [ ] Show Web Vitals improvements and the axe checks passing in CI
- [ ] Run the app from its production container

**Explain, out loud:**

- [ ] Client, server, static and revalidated rendering, and when you'd pick each
- [ ] What a Server Component sends to the browser, and what `"use client"` really means
- [ ] Why a Server Action is a public endpoint
- [ ] `staleTime` vs `gcTime` in TanStack Query
- [ ] What LCP, INP and CLS measure, and one fix for each
- [ ] Why a `div` with `onClick` isn't a button

## Out of scope this week

Internationalization, CMS integrations, Next.js on serverless AWS setups, design systems, React Native, authentication libraries beyond reusing Week 5's sessions.

## Streams this week

Concept stream ideas, pick 2-3:

- One page built four ways in Next.js, measured
- Where does this code run? Server and Client Components explained
- Why is my Next.js data stale? Caching, drawn and tested live
- Deleting 200 lines of fetching code with TanStack Query

Teaching approaches you could try: show the page source and network requests first, and ask chat where the code ran; or draw the server and the browser as two boxes and move components between them as you explain.

Portfolio video candidate: "Next.js rendering strategies finally explained: one page, four ways, with real numbers."

## Interview questions for the tutor to use

- Explain SSR, SSG and ISR. When would you use each?
- What's the difference between a Server Component and a Client Component?
- What happens to props passed from a Server Component to a Client Component?
- How do you keep Server Actions secure?
- Why use TanStack Query if you can fetch in Server Components?
- What are the Core Web Vitals, and how have you improved one?
- How do you make a custom dropdown accessible?

## Design question

A company has a separate backend API (used by its mobile app too) and is building a new Next.js web app. Where should data fetching live: Server Components calling the API, the browser calling the API directly, or a backend-for-frontend layer in Next.js? Consider authentication, caching, latency, and what happens when the API changes.