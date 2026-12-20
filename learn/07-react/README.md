# Week 7: React and TypeScript, from the inside

## Mission

Understand why React behaves the way it does, by taking a bloated, AI-written React app and refactoring it until it's clean, fast and easy to change, then deploying it to S3 and CloudFront.

You've been writing React for six weeks of this plan. This week you go inside it. The junior React developer knows the hooks. The senior one knows when a component renders and why, where each piece of state belongs, and how to keep a growing codebase from tangling.

## What you'll have at the end

- `messy-app/`: the original bloated app, untouched, for comparison
- `clean-app/`: your refactored version, with the same features
- `REFACTOR.md`: every major change with before and after code, why it was wrong, and the measurement where one applies
- A tiny React of your own (stretch), or at least a working render tracer
- The clean app live on S3 and CloudFront
- The ability to explain each concept below in 60-90 seconds

## Setup

- Vite + React 19 + TypeScript with `strict: true`
- React DevTools (Components and Profiler tabs), with "Highlight updates when components render" turned on
- ESLint with `eslint-plugin-react-hooks`
- An AWS budget alert, before the deploy part

**Make the messy app first.** Ask an AI agent, in one prompt with no guidance, to build a feature-rich personal finance tracker: accounts, transactions with filters and search, categories, budgets with progress bars, a dashboard with charts, a settings page, all data in `localStorage`, plus a fake "sync" API with delays. Don't review the code; accept whatever it produces. It will almost certainly contain the problems this week is about, and refactoring realistic AI output is a real job skill. Commit it as `messy-app/` and never edit that folder.

Before refactoring, write tests for the main user flows (Testing Library, as in Week 4), so you know the refactor didn't break behavior.

## How the week flows

```
1 How React renders (start here)
        │
        ├─► 2 Effects: you probably don't need that one
        ├─► 3 State design
        ├─► 4 Re-renders and memoization
        │
        └─► 5 Composition patterns ─► 6 TypeScript that carries meaning ─► 7 Structure by feature
                                                                                     │
                                                         8 Deploy to S3 + CloudFront ◄┘
                      9 Build a tiny React (stretch)
                     10 React 19 actions and optimistic UI (stretch)
```

**Core:** 1-8. **Stretch:** 9 and 10.

---

## 1. How React renders (core, start here)

**Understand:** rendering means React calls your component function to find out what the UI should be; committing means React changes the real DOM to match. A component re-renders when its state changes, when its parent re-renders, or when a context it reads changes. Props changing isn't the trigger; the parent rendering is.

**Build:** `render-lab/`, a small playground (separate from the refactor):

- A `useRenderCount` hook that logs each component's renders
- A parent with a counter and three children: one with no props, one with a prop that never changes, one wrapped in `memo`. Predict which ones re-render on each click, then check.
- A list where items are keyed by index vs by stable ID: add an item at the top and watch input state jump to the wrong row
- Change a component's `key` on purpose to reset its state
- Read the console in Strict Mode and explain the double renders and double effects in development

**Junior trap:** "a component re-renders when its props change," or using index keys everywhere.

**Why it bites:** the wrong mental model makes every performance and state bug a mystery. Index keys silently attach state to the wrong items when lists change.

**Senior way:** predict renders before running code, use stable IDs as keys, and use `key` deliberately to reset state.

**Reps:** without running it, predict the render log for three new component trees the tutor gives you. Then check.

**Read real code:** read the "Render and Commit," "Preserving and Resetting State" and "You Might Not Need an Effect" pages on react.dev in full. They're short and they're the source of truth.

## 2. Effects: you probably don't need that one (core)

**Understand:** effects are for synchronizing with things outside React (the DOM API, a subscription, a timer, a non-React widget). Most effects in real codebases shouldn't exist.

**Build:** in `clean-app/`, list every `useEffect` from the messy app in `REFACTOR.md`, classify each, and fix it:

- **derived state** stored and synced by an effect → compute it during render
- **reacting to a user event** in an effect → move the logic into the event handler
- **resetting state when a prop changes** → use a `key`
- **fetching** in an effect with no cleanup → handle cancellation and race conditions properly (Week 8 replaces this with TanStack Query)
- **subscribing to an external store** (`localStorage` changes, window size, online status) → `useSyncExternalStore`
- **genuinely needed** → keep it, with a correct dependency list and cleanup

Count effects before and after.

**Junior trap:** effects chaining into other effects, effects that set state that triggers another effect, silencing the dependency lint rule.

**Why it bites:** extra renders, flickers of wrong UI, race conditions, and bugs that only appear in some orders of events. Silenced lint rules hide stale values that show up as "random" bugs.

**Senior way:** derive what you can, handle events in handlers, reserve effects for real external synchronization, and treat the lint rule as correct until proven otherwise.

**Break it:** in the messy app, find an effect chain and make it show inconsistent UI for one frame (record it with the Performance panel or slow down the CPU). Then show your fix doesn't.

## 3. State design (core)

**Understand:** most React complexity comes from state living in the wrong place, existing twice, or being able to contradict itself.

**Build:**

- Map every piece of state in the messy app: where it lives, who reads it, who writes it. Draw it in Excalidraw.
- Classify each: local UI state, lifted shared state, derived (shouldn't be state at all), URL state (filters, tabs, selected items), server or persisted state, global app state
- Move each to where it belongs: filters into the URL, derived values computed, server state isolated behind a data layer, global state only for what's truly global (the current user, theme)
- Replace boolean soup (`isLoading`, `isError`, `isSuccess`, `data` all separate) with one status value modeled as a discriminated union, using `useReducer` where transitions matter

**Junior trap:** everything in one big context or store, the same data copied into several components' state, booleans that can be `true` together when that's impossible.

**Why it bites:** one context change re-renders the whole app. Copies drift apart ("why does the header show a different balance?"). Impossible state combinations show up as UI bugs nobody can reproduce.

**Senior way:** state as low as possible, as high as necessary, a single source of truth for each fact, and types that make impossible states impossible to represent.

**Reps:** model a file upload's states (idle, uploading with progress, failed with error, done with URL) as a discriminated union and a reducer, from scratch.

## 4. Re-renders and memoization (core)

**Understand:** re-rendering is usually cheap. It becomes a problem when expensive components re-render often for no reason. Memoization is one fix; moving state and using composition is often a better one.

**Build:**

- Profile the messy app's slowest interaction (typing in the transaction search is a good candidate) with the React Profiler and record the numbers
- Fix it first without memoization: move state down into the component that needs it, or pass expensive parts as `children` so they aren't re-rendered by the parent
- Then add `memo`, `useMemo` or `useCallback` only where the Profiler still shows a real cost
- Remove every memoization from the messy app that doesn't measurably help, and note why
- Read what the React Compiler does (it can add memoization automatically) and decide in `DECISIONS.md` whether you'd enable it for this app

**Junior trap:** `useCallback` on every function and `useMemo` on every value, or no understanding of why a memoized component still re-renders (a new object or function passed as a prop).

**Why it bites:** memoization costs memory and comparisons, clutters code, and breaks silently when one prop isn't stable, so you pay the cost and get no benefit.

**Senior way:** measure, restructure first, memoize precisely, measure again.

**Break it:** wrap a child in `memo`, pass it an inline object prop, and show in the Profiler that it still re-renders every time.

## 5. Composition patterns (core)

**Understand:** good React code is built from small pieces that combine, instead of large components with dozens of props and flags.

**Build** in the clean app:

- **Compound components:** turn the messy app's `<Modal title showClose closeOnOverlay footer ...>` style into `<Dialog>`, `<Dialog.Trigger>`, `<Dialog.Content>`, `<Dialog.Close>`
- **Headless logic in a hook:** a `useCombobox` or `useDisclosure` hook holding behavior, with markup left to the caller
- **Slots via `children`** instead of `renderX` props everywhere
- **Custom hooks done right:** extract repeated logic into hooks with a clear, small API, and avoid hooks that secretly fetch, subscribe and set global state all at once
- Replace one "god component" (probably the dashboard) with smaller pieces

**Junior trap:** a component with fifteen boolean props, copy-pasted logic across pages, custom hooks that are just a whole component's body moved elsewhere.

**Why it bites:** every new requirement adds another prop and another `if`, and every change risks breaking a combination nobody tested.

**Senior way:** composition over configuration, behavior in hooks, rendering left to the caller.

**Read real code:** read Radix UI's Dialog primitive. Find how its parts share state (context) and how it handles focus and the Escape key.

## 6. TypeScript that carries meaning (core)

**Understand:** types are documentation the compiler checks. Good types make wrong code fail to compile; weak types (`any`, casts everywhere) just add noise.

**Build:**

- Remove every `any` and every `as` cast from the messy app's code you keep, or justify the ones that stay in a comment
- A generic `DataTable<T>` component where column definitions are checked against `T`'s keys
- Discriminated unions for transaction types (income, expense, transfer, each with its own fields) and for async status, with exhaustive `switch` statements that fail to compile when a new case is added (`never` check)
- `satisfies` for config objects, `as const` for fixed lists, utility types (`Pick`, `Omit`, `Partial`, `Record`) where they genuinely help
- Validate data from `localStorage` and the fake API with Zod at the boundary, and derive the TypeScript types from the schemas

**Junior trap:** `any` to make the error go away, optional fields everywhere instead of unions, trusting data from storage or APIs because "it has a type."

**Why it bites:** the compiler stops protecting you exactly where bugs happen. Types on unvalidated external data are lies that crash at runtime.

**Senior way:** strict mode, types that model the domain, validation at every boundary, and casts only with a reason.

**Reps:** write the generic table's column type from scratch, without looking.

## 7. Structure by feature (core)

**Understand:** as an app grows, folder structure decides whether a change touches one place or ten.

**Build:**

- Reorganize from `components/`, `hooks/`, `utils/` into feature folders: `features/transactions/`, `features/budgets/`, `features/accounts/`, plus a small `shared/` for genuinely shared UI
- Each feature exposes a small public `index.ts`; other features import only from it
- Enforce it with an ESLint rule (`no-restricted-imports`, or a boundaries plugin) and confirm a forbidden import fails the lint
- Record the structure and its rules in `DECISIONS.md`

**Junior trap:** a `components/` folder with 80 files, utilities imported from anywhere into anywhere.

**Why it bites:** nobody can tell what depends on what, so every change is risky and deleting a feature means hunting across the codebase.

**Senior way:** code that changes together lives together, with explicit boundaries.

**Shortcut is fine when:** small apps (a few screens) don't need any of this. Introduce it when the pain appears.

## 8. Deploy to S3 and CloudFront (core)

**Understand:** a React single-page app is just static files. The interesting parts are keeping the bucket private, caching correctly, and making deep links work.

**Build:**

- A private S3 bucket (block all public access) and a CloudFront distribution reading from it through Origin Access Control
- Caching: long and immutable for hashed assets, short or none for `index.html` (exactly Week 6's rules)
- Deep links: configure CloudFront to return `index.html` for unknown paths so `/budgets/42` works on refresh
- A deploy script: build, upload assets first, then `index.html`, then invalidate only `/index.html`
- HTTPS on the CloudFront domain

**Junior trap:** a public bucket with static website hosting, or invalidating `/*` on every deploy.

**Why it bites:** a public bucket exposes everything in it and skips the CDN's protection. Invalidating everything on each deploy throws away your cache and can cost money at scale.

**Senior way:** private origin, CDN in front, cache by file type, targeted invalidation.

**Cost and teardown:** a small static site on CloudFront and S3 costs very little at this scale, but check the free tier and current pricing. Keep it running only if you want it in your portfolio; otherwise delete the distribution (disable it first) and the bucket at the end of the week.

## 9. Build a tiny React (stretch)

Follow Rodrigo Pombo's "Build your own React" to write a minimal version with `createElement`, rendering, a simple reconciler and `useState`. Afterwards, explain in your own words why keys and immutable updates matter, from the inside.

## 10. React 19 actions and optimistic UI (stretch)

Rebuild one form with `useActionState` and add an optimistic update with `useOptimistic` (for example, a new transaction appearing before the fake sync finishes, and rolling back if it fails). Compare the code with your hand-written version.

---

## Backend side

None this week: it's a frontend deep dive. If you miss the backend, swap the fake "sync" API for a small real Fastify API, but only after concepts 1-8 are done.

## Real codebase task

**Excalidraw** (you already use it daily). It's a large, real React and TypeScript codebase.

1. Find what happens when you pick the rectangle tool and draw: from the toolbar click to the element appearing on the canvas. Ignore everything else.
2. Find how the app state is stored and updated (it doesn't use a typical state library).
3. Find a "good first issue," reproduce it, and write up the cause, as a comment or a pull request.

Alternative: Radix UI primitives or shadcn/ui.

## Weekly threads

- **Tests:** user-flow tests written before refactoring, all still passing at the end.
- **Numbers:** effects count, `any` count, re-renders and Profiler time for the slowest interaction, bundle size, before and after.
- **Decision:** feature structure rules, whether to enable the React Compiler, where server state will live.

## Done when you can

**Do:**

- [ ] Show the messy and clean apps side by side, with the same features and passing tests
- [ ] Show the effect count and `any` count before and after
- [ ] Show the slowest interaction before and after in the Profiler
- [ ] Show a forbidden cross-feature import failing the lint
- [ ] Open the clean app on CloudFront and refresh on a deep link

**Explain, out loud:**

- [ ] What triggers a re-render, and what rendering vs committing means
- [ ] Why index keys cause bugs
- [ ] Four kinds of effects that shouldn't be effects, and what to do instead
- [ ] How you decide where a piece of state lives
- [ ] When `memo` helps and why it sometimes silently doesn't
- [ ] How a discriminated union makes impossible states impossible

## Out of scope this week

Next.js and server rendering (Week 8), TanStack Query (Week 8), styling systems and design, animation libraries, React Native.

## Streams this week

Concept stream ideas, pick 2-3:

- Refactoring an AI-written React app live: deleting the bloat
- You probably don't need that `useEffect`
- Why your component re-renders: predicting renders before running code
- TypeScript that catches bugs instead of just adding noise

Teaching approaches you could try: show a piece of messy code and ask chat what's wrong before fixing it; or draw the component tree and highlight exactly which nodes re-render on each change.

Portfolio video candidate: "Refactoring a bloated AI-generated React app: what I deleted and why."

## Interview questions for the tutor to use

- When does a React component re-render?
- What's the difference between rendering and committing?
- Give three cases where people use `useEffect` but shouldn't.
- How do you decide between local state, context, a store and URL state?
- When would you use `useMemo`? When is it a waste?
- How would you type a reusable table component in TypeScript?
- How do you structure a React app that will grow to 50 screens?

## Design question

A React app has grown to 50 screens and three teams work on it. Releases keep breaking each other's features. How would you restructure the codebase and the way teams work in it? Consider feature boundaries, shared components, ownership, testing, and whether micro-frontends are worth it.