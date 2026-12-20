# Week 5: Auth and security

## Mission

Build login three ways (server sessions, JWT, and "Sign in with Google") in one small multi-user app, add real authorization, then attack your own app and fix everything you break into.

Auth is where "it works" and "it's safe" are furthest apart. The junior version logs people in. The senior version knows exactly what an attacker can do with a stolen cookie, a leaked token, a forged request or a guessed ID, and has closed each door on purpose.

## What you'll have at the end

- `teamboard/`: a small team task board (teams, boards, tasks) with three roles: owner, member, viewer
- Three auth implementations side by side: server sessions, JWT access + refresh tokens, and Google sign-in (OIDC)
- `SECURITY.md`: every attack you ran, how it worked, and how you fixed it
- Secrets loaded from AWS Systems Manager Parameter Store instead of files
- The ability to explain each concept below in 60-90 seconds

## Setup

- The Week 4 setup: Docker Compose with Postgres, Fastify API, Vite + React frontend
- Libraries: `argon2` (password hashing), `jose` (JWT), `openid-client` (OIDC), `@fastify/cookie`, `@fastify/helmet`, `zod`, `dompurify`
- A Google Cloud project with an OAuth client. Google only accepts redirect URIs on real public domains or `localhost`, so use `http://localhost:<port>` for the redirect this week, not `booking.test`.
- An AWS budget alert, before the Parameter Store part
- Keep the OWASP Cheat Sheet Series open: it's the reference senior engineers actually use for this

## How the week flows

```
1 Passwords done right ─► 2 Server sessions ─► 3 JWT access + refresh ─► 4 Sign in with Google (OIDC)
                                                                                   │
                         5 Authorization (roles + ownership) ◄─────────────────────┘
                                         │
                         6 Attack your own app ─► 7 Secrets in AWS Parameter Store
                         8 Supply chain basics (stretch)
                         9 Passkeys (stretch)
Frontend side: start with 2, grow it as each auth method arrives.
```

**Core:** 1-7 and the frontend side. **Stretch:** 8 and 9.

---

## 1. Passwords done right (core, start here)

**Understand:** you never store passwords, only slow, salted hashes of them, so a stolen database doesn't hand attackers every user's password (which they'd try on other sites).

**Build:**

- `POST /auth/signup` and `POST /auth/login` with email and password, hashing with argon2id (OWASP's minimum: 19 MiB of memory, 2 iterations, 1 degree of parallelism). Time how long one hash takes on your machine.
- Login returns the same error and takes about the same time whether the email exists or not.
- Password reset: `POST /auth/reset-request` creates a random token (32 bytes from `crypto.randomBytes`), stores only its hash with a 30-minute expiry, and "emails" the link (log it to the console). `POST /auth/reset` checks the hash, sets the new password, marks the token used, and ends every existing session for that user.
- A simple per-account slowdown after repeated failed logins. (Proper rate limiting is Week 6.)

**Junior trap:** MD5 or SHA-256 of the password, "Email not found" vs "Wrong password" messages, reset tokens stored in plain text or that never expire.

**Why it bites:** fast hashes are cracked by the billion per second on a GPU. Different messages let attackers list which emails have accounts. A leaked database with plain reset tokens is a leaked set of accounts.

**Senior way:** a slow, memory-hard hash (argon2id, or bcrypt where argon2 isn't available), identical responses for unknown users, single-use hashed tokens with short expiry, and sessions revoked on password change.

**Shortcut is fine when:** you don't store passwords at all, because you only offer Google sign-in or magic links. That's often the right call for a small product.

**Break it:** hash 10,000 common passwords with SHA-256 and with argon2id, and compare the time. Then time a login with a known email vs an unknown one, before and after your fix.

## 2. Server sessions (core)

**Understand:** you met cookies and sessions in Week 1, in memory. Now they live in the database, survive restarts, and you control their whole life.

**Build:**

- A `sessions` table: ID (store a hash of the session token, not the token itself), user ID, created at, last seen, expires at, user agent
- A new session ID on login (rotation), an idle timeout (30 minutes) and an absolute timeout (7 days)
- `POST /auth/logout` deletes the session, and `POST /auth/logout-all` deletes every session for the user
- A "your active sessions" endpoint and page, with a button to end any one of them
- Cookie: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`

**Junior trap:** sessions that never expire, logout that only clears the cookie, and no way to end sessions on other devices.

**Why it bites:** a session stolen once works forever. "Log out" on a shared computer doesn't actually log anyone out. After a password leak, there's no way to kick the attacker out.

**Senior way:** sessions are revocable, expire on idle and absolutely, are rotated on login and privilege changes, and are listed for the user.

**Break it:** copy your session cookie into `curl`, log out in the browser, and confirm the copied cookie stops working. Then do the same with Week 1's in-memory version, restart the server, and explain the difference.

## 3. JWT access and refresh tokens (core)

**Understand:** a JWT is a signed (not encrypted) JSON payload. The server can verify it without a database lookup, which is its strength and its weakness: you can't easily take one back.

**Build,** as an alternative login mode in the same app:

- Sign short-lived access tokens (15 minutes) with `jose`, using an asymmetric algorithm (`EdDSA` or `ES256`), with `sub`, `exp`, `iat`, `iss` and `aud`
- Verify with an explicit allowed algorithm list, issuer and audience
- Refresh tokens: random, stored hashed in the database, sent in an `HttpOnly` cookie scoped to `Path=/auth/refresh`, rotated on every use
- Reuse detection: if an already-used refresh token comes back, revoke the whole token family (someone stole it)
- Decode a token at jwt.io-style tools (or with `atob`) and show that anyone can read the payload

**Junior trap:** long-lived JWTs (days or weeks) stored in `localStorage`, sensitive data in the payload, verification that trusts the token's own `alg` header, and no way to log someone out.

**Why it bites:** a stolen token stays valid until it expires, and there's no "log out everywhere." Anything in the payload is readable by anyone who has the token. Algorithm confusion bugs have let attackers forge tokens in real libraries.

**Senior way:** short access tokens, rotated refresh tokens with reuse detection, explicit verification settings, and honesty that you've traded easy revocation for fewer database lookups.

**Shortcut is fine when:** a single web app with one backend is usually simpler and safer with server sessions. JWTs earn their complexity with several services or third-party APIs verifying the same identity. Record your choice for this app in `DECISIONS.md`.

**Break it:** change one character of a token's payload and send it. Then reuse a refresh token twice and confirm the second use logs out the whole family.

## 4. Sign in with Google (core)

**Understand:** OAuth 2 lets an app get permission from another service; OpenID Connect (OIDC) adds a signed ID token that says who the user is. "Sign in with Google" is OIDC using the authorization code flow with PKCE.

**Build,** using `openid-client` (its API changed in recent major versions, so check its current docs):

- Discover Google's configuration, redirect to Google with `state`, `nonce` and a PKCE challenge
- Handle the callback: check `state`, exchange the code, validate the ID token (`iss`, `aud`, `exp`, `nonce`), then create your own session (sessions from concept 2)
- Account linking: if a user with that email exists, link only when Google says `email_verified` is true
- Draw the whole flow in Excalidraw before writing code, then check your drawing against what you see in the DevTools Network tab

**Junior trap:** the implicit flow with tokens in the URL, skipping `state`, trusting any email Google returns, or using Google's access token as your app's session.

**Why it bites:** without `state`, an attacker can log a victim into the attacker's account (login CSRF). Linking unverified emails lets someone take over an existing account. Google's tokens are for calling Google, not for proving identity to your API.

**Senior way:** authorization code with PKCE, `state` and `nonce` checked, the ID token validated, then your own session. Use a well-maintained library for the protocol; understand every step it does.

**Shortcut is fine when:** a hosted auth provider (Clerk, Auth0, Supabase Auth, or a library like Better Auth or Auth.js) does all of this for you, and for most startups that's the right business call. You're building it once so you can judge and debug those tools.

**Break it:** remove the `state` check and explain the login CSRF it allows. Send a modified callback URL with a different `code` and see what fails.

**Read real code:** in `openid-client` or Better Auth, find where the ID token's `nonce` is checked.

## 5. Authorization: roles and ownership (core)

**Understand:** authentication is who you are; authorization is what you're allowed to do. Most real breaches in web apps are authorization bugs, not broken passwords.

**Build:**

- Teams with members and roles: owners manage members, members edit tasks, viewers only read
- One authorization layer: functions like `can(user, 'task:update', task)` used by every route, instead of checks scattered through handlers
- Ownership checks on every resource fetched by ID: `GET /tasks/:id` must confirm the task belongs to a team the user is in
- Tests for the authorization matrix: every role against every action, including "user from another team"

**Junior trap:** check roles only in the frontend (hide the button), or check `isLoggedIn` and fetch any resource by ID.

**Why it bites:** anyone can call your API directly with `curl`. Changing `/tasks/41` to `/tasks/42` and seeing someone else's data (IDOR, insecure direct object reference) is one of the most common real-world vulnerabilities.

**Senior way:** deny by default, check on the server for every request, one place for the rules, and scope every query to what the user may see (`WHERE team_id IN (...)`).

**Shortcut is fine when:** a single-user app has no one else's data to protect. As soon as there are two users, this matters.

**Break it:** log in as a viewer from team A and try, with `curl`, to read, edit and delete team B's tasks, and to promote yourself to owner. Every attempt must fail.

**Reps:** write the authorization matrix test for a new resource from scratch.

## 6. Attack your own app (core)

**Understand:** you only really understand a vulnerability after exploiting it yourself. Do every attack against your own local app only.

**Build:** on a branch, deliberately add each hole, exploit it, then fix it properly and keep the test that proves it's closed.

- **Stored XSS:** render task descriptions with `dangerouslySetInnerHTML` (or a markdown renderer without sanitizing). Save a description that runs a script, and show it reading the page and sending requests as the victim. Fix: render as text, or sanitize with DOMPurify, and add a Content Security Policy with `@fastify/helmet` (no inline scripts).
- **CSRF:** add a "delete task" route that works with `GET`, then make a page on `evil.test` that triggers it with an image tag. Show `SameSite=Lax` blocking cross-site `POST` but not your `GET`. Fix: state changes only via non-`GET` methods, plus an `Origin` header check or CSRF token.
- **SQL injection:** build a search query by string concatenation. Use it to read another team's tasks and list the `users` table. Fix: parameterized queries everywhere.
- **IDOR:** covered in concept 5; include it in `SECURITY.md`.
- **Security headers:** check your responses with the browser and a header scanner, and add `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy` and a CSP.

**Junior trap:** "React escapes everything, so XSS isn't possible," "we use cookies, so CSRF is handled by the browser," "the ORM prevents injection."

**Why it bites:** each is mostly true, which is exactly why the exceptions (raw HTML, user-supplied URLs, mutating `GET`s, raw queries inside the ORM) ship to production unnoticed.

**Senior way:** know each defense's exact boundary, layer defenses (escaping plus CSP; SameSite plus Origin checks), and keep tests for every fixed hole.

**Shortcut is fine when:** never for these. But you don't need every defense everywhere: a CSP for an internal admin tool can be simpler than one for a public app.

`SECURITY.md` format per attack: what the hole was, the exact exploit, what an attacker gains, the fix, and the test that proves it.

## 7. Secrets in AWS Systems Manager Parameter Store (core)

**Understand:** secrets (database passwords, signing keys, Google client secret) shouldn't live in files that get copied, committed or baked into images. A secrets store keeps them encrypted, access-controlled and auditable.

**Build:**

- Store the Google client secret, the JWT private key and the database URL as `SecureString` parameters under a path like `/teamboard/dev/`
- An IAM user or role with permission to read only `/teamboard/dev/*`
- On startup, the API loads them with the AWS SDK v3 (`@aws-sdk/client-ssm`, `GetParametersByPath` with decryption), validates them with Zod, and fails fast if any are missing
- Local AWS credentials via `aws configure sso` or a named profile, never written into the project
- Local development can still use `.env` (committed only as `.env.example`); the loading code chooses the source by environment

**Junior trap:** secrets in `.env` committed "just once," secrets as Docker build arguments, one shared admin AWS key on every machine.

**Why it bites:** git history keeps the secret even after you delete the file. Build arguments end up in image history. One leaked admin key exposes everything.

**Senior way:** secrets fetched at runtime from a store, least-privilege access per app and environment, rotation possible without code changes, and a plan for what to do when one leaks (rotate first, then investigate).

**Cost:** standard Parameter Store parameters are free; decryption uses the AWS-managed key. Check the current pricing page if you use advanced parameters.

**Break it:** remove one parameter and confirm the API refuses to start with a clear message. Try reading a parameter outside `/teamboard/dev/` with the app's credentials and confirm it's denied.

## 8. Supply chain basics (stretch)

Run `npm audit` and read the results critically (which ones actually affect your code?). Install with `npm ci` in CI. Try `--ignore-scripts` and see which packages break. Turn on Dependabot or Renovate for this week's folder. Pick one dependency and check its maintainers, download trend and recent releases: would you notice if it were hijacked?

## 9. Passkeys (stretch)

Add passkey login with `@simplewebauthn/server` and `@simplewebauthn/browser`. Explain why a passkey can't be phished the way a password can.

---

## Frontend side (core)

- **Protected routes:** a route guard that waits for the session check, shows a loading state instead of flashing the login page, and redirects to login with a return URL
- **Session expiry:** when any request gets 401, the app tries one refresh (JWT mode) or sends the user to login, keeps their unsaved form input, and returns them to where they were
- **Accessible forms:** every input has a visible label; errors are announced (`aria-describedby`, `aria-invalid`, a summary with focus moved to it on submit); correct `autocomplete` values (`email`, `current-password`, `new-password`) so password managers work; a show-password toggle that's a real button
- **Role-aware UI:** hide or disable actions the user can't perform, as a convenience only, since the server is what enforces it
- **Active sessions page** with "sign out other devices"

**Junior trap:** checking auth by reading a token from `localStorage` on every render, a login page that flashes before redirecting, errors shown only by red borders.

## Real codebase task

Pick one: Better Auth, Auth.js, `jose` or `openid-client`.

1. Trace one sign-in from the redirect to the session cookie being set. Find where the session is created and where the cookie's attributes are chosen.
2. Find an open issue about sessions, cookies or OAuth providers with a clear reproduction. Reproduce it and write up the cause, as a comment or a pull request.

## Weekly threads

- **Tests:** the authorization matrix, a test for every fixed vulnerability, token reuse detection, session expiry.
- **Numbers:** argon2id vs SHA-256 time per hash, login timing for known vs unknown emails before and after the fix.
- **Decision:** sessions vs JWT for this app, build auth yourself vs use a provider for a real startup.

## Done when you can

**Do:**

- [ ] Sign up, log in, reset a password, and log out of all devices, with sessions in the database
- [ ] Log in with JWT mode and with Google, and show refresh-token reuse detection working
- [ ] Show every cross-team `curl` attempt failing
- [ ] Demonstrate XSS, CSRF and SQL injection on the vulnerable branch, and show each fix and its test
- [ ] Start the API with secrets from Parameter Store, and watch it refuse to start without them

**Explain, out loud:**

- [ ] Why password hashes must be slow, and what a salt does
- [ ] Sessions vs JWT: what each stores, and the revocation trade-off
- [ ] The authorization code flow with PKCE, step by step, and what `state` protects against
- [ ] What IDOR is and how you prevent it everywhere at once
- [ ] Where React's XSS protection ends
- [ ] Why `SameSite=Lax` isn't a complete CSRF defense on its own

## Out of scope this week

Full rate limiting (Week 6), multi-factor authentication beyond the passkey stretch, SAML and enterprise single sign-on, Kubernetes secrets, Terraform (Week 10).

## Streams this week

Concept stream ideas, pick 2-3:

- Hacking my own app: XSS, CSRF and SQL injection, then fixing each one
- Sessions vs JWT: what each actually stores, and why JWT logout is hard
- "Sign in with Google," drawn step by step and then built
- The most common real-world bug: changing one number in a URL

Teaching approaches you could try: start every topic with the attack working on screen, then fix it; or draw the attacker as a separate actor on your Excalidraw diagrams and trace what they can reach.

Portfolio video candidate: "I hacked my own app 4 ways, then fixed it."

## Interview questions for the tutor to use

- How should passwords be stored? Why not SHA-256?
- Sessions or JWT for a typical web app? Defend your answer.
- How do you log a user out of all devices when you use JWTs?
- Walk me through "Sign in with Google." What's PKCE for?
- What's the difference between authentication and authorization? Give an authorization bug you've seen or caused.
- How do you prevent XSS in a React app? What about CSRF?
- A secret was committed to a public repo. What do you do, in order?

## Design question

A product has a web app, a mobile app and a public API used by partners. Design how each one authenticates: what kind of tokens or sessions, how long they live, how they're revoked, and how a partner's access is limited to only what they need.