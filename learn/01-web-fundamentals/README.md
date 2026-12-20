# Week 1: Web fundamentals

## Mission

Serve a small app at `https://booking.test` through a reverse proxy you configured, and be able to explain and debug every hop of one request: browser, DNS, TCP, TLS, proxy, app.

This week is about debugging as much as building. The junior reaction to a CORS error, a dropped cookie or a 502 is to search the message and paste config until it goes away. The senior reaction is to find which hop failed and prove it with evidence. By Sunday you should be able to do the second one.

## What you'll have at the end

- A folder of small Node/TypeScript programs: a hand-written HTTP server, a toy reverse proxy, a session API with CORS
- nginx running in Docker in front of them with local HTTPS
- `FAILURES.md`: at least six real failures you caused on purpose, each with symptom, evidence, the hop it lived at, and the fix (this is a portfolio piece and a video, not a journal)
- The ability to explain each concept below in 60-90 seconds

## Setup

- Node 22 LTS or newer, TypeScript, `tsx` to run `.ts` files with no build step
- `curl`, `dig`, `openssl`, `mkcert`, Wireshark, Docker
- In your hosts file, point `booking.test`, `api.booking.test` and `evil.test` at `127.0.0.1`. (`.test` is reserved for testing; `.local` belongs to mDNS and can cause slow lookups.)
- In the browser: get used to the DevTools Network tab (timing view) and Application tab (cookies)

## How the week flows

There's no fixed daily order. Start with concept 1, because everything else sits on it. After that, follow the arrows in whatever order your energy goes:

```
1 HTTP over TCP ──► 2 DNS & hostnames ──┐
        │                               ├──► 4 Reverse proxy & nginx ──► 5 Cookies & sessions ──► 6 CORS
        └─────────► 3 TLS & HTTPS ──────┘
                                         7 Tracing every hop: practice it throughout, finish with the drill
```

2 and 3 can go in either order. 5 needs the same-origin setup from 4. 6 needs the sessions from 5. Each concept is done when you can do its "break it" experiment and explain the result out loud.

---

## 1. HTTP over TCP (start here)

**Understand:** HTTP is plain text sent over a TCP connection. Every framework is a parser sitting on top of that.

**Build:** `http-raw/server.ts` using only `node:net` (no `http` module, no Express).

- Parse the request yourself: request line, headers up to the blank line (`\r\n\r\n`), then exactly `Content-Length` bytes of body.
- Routes: `GET /` (HTML page), `GET /api/time` (JSON), `POST /api/echo` (returns the body), 404 for unknown paths, 405 with an `Allow` header for the wrong method.
- Every response sends a status line, `Content-Type`, `Content-Length` and `Connection`.
- Keep-alive: several requests on one socket; close on `Connection: close`.
- Limits: 431 for headers over 8 KB, 400 for a malformed request line.

**Junior trap:** treat one `data` event as one whole request, `split('\r\n')` it, ignore `Content-Length`.

**Why it bites:** TCP is a stream of bytes, not messages. One request can arrive in three chunks, or two requests in one. Wrong body handling causes hanging connections behind proxies, half-read uploads, and request smuggling bugs.

**Senior way:** buffer until the headers are complete, read exactly `Content-Length` bytes, keep leftover bytes as the start of the next request, and cap every size.

**Shortcut is fine when:** always, in production. You never ship your own parser. The point is that `curl -v` output and proxy errors stop being mysterious.

**Break it:** send a `Content-Length` larger than the body and watch curl hang. Send a request split into 3 writes with pauses and make sure your server still answers correctly. Send a 20 KB header.

**Reps:** after it works, rewrite the request parser from scratch once without looking. It should be noticeably faster the second time.

**Read real code:** in the Express repo, open `lib/response.js` and find how `res.send` sets `Content-Length` and `ETag`. Compare it with what you did by hand.

## 2. DNS and hostnames

**Understand:** a hostname resolves through a chain of caches and authoritative servers. Caching (TTL) explains most "works for me, not for them" problems.

**Build:**

- Route by the `Host` header in your server: `booking.test` serves HTML, `api.booking.test` serves JSON, anything else gets 404. One server, two sites (virtual hosting).
- `dns-check/resolve.ts`: resolve `booking.test` and a real domain with both `dns.lookup` and `dns.resolve4`. One of them fails for `booking.test`; find out why.
- With `dig` on a real domain you use: `dig +trace`, query A, AAAA, CNAME, MX, TXT and NS records, watch the TTL count down on repeat queries, and compare your resolver's answer with the authoritative server's.

**Junior trap:** a DNS change "isn't working," so keep refreshing, flush random caches, or hardcode an IP.

**Why it bites:** the old answer sits in browser, OS, router and ISP caches until its TTL expires. Change a record with a 24-hour TTL and some users hit the old server for a day. Hardcoded IPs break silently when infrastructure moves.

**Senior way:** lower the TTL ahead of a migration, switch, then raise it again. Debug by asking the authoritative server directly (`dig @<nameserver>`) so you know exactly who is stale.

**Shortcut is fine when:** stable records with long TTLs are normal; most small sites never plan TTLs.

**Break it:** point `api.booking.test` at a wrong address and diagnose it with `curl -v`. Then explain why `dig booking.test` says the name doesn't exist while the browser loads it fine. Try `curl --resolve` to test a hostname without touching DNS at all.

## 3. TLS and HTTPS

**Understand:** TLS adds encryption, integrity and identity under HTTP. The certificate chain is how the browser decides to trust the server. The HTTP inside is unchanged.

**Build:**

- `mkcert -install`, then one certificate for `booking.test` and `api.booking.test`.
- Wrap your concept-1 parser in `node:tls` (`tls.createServer`) on port 8443. Same parser, now encrypted. That's the proof that HTTPS is HTTP inside TLS.
- Inspect with `openssl s_client -connect booking.test:8443 -servername booking.test`: find the protocol version, cipher, issuer, SAN list and expiry. Do the same against a real site and identify leaf, intermediate and root.

**Junior trap:** on a certificate error, use `curl -k`, `NODE_TLS_REJECT_UNAUTHORIZED=0` or `rejectUnauthorized: false`, and leave it in.

**Why it bites:** these turn off identity checking entirely, so anyone in the middle can impersonate the server. Clicking through browser warnings in development trains you to ignore them, and HTTPS-only behavior (Secure cookies, some browser APIs) can't be tested over plain HTTP.

**Senior way:** a local certificate authority (mkcert) in development; automated certificates and renewal in production (ACME, such as Let's Encrypt), with alerts before expiry.

**Shortcut is fine when:** plain HTTP on `localhost` is fine for most development, since browsers treat `localhost` as a secure context.

**Break it:** request `https://127.0.0.1:8443` (name mismatch, explain SNI and SAN from the error); serve a plain self-signed cert made with `openssl req -x509` (untrusted issuer); send plain `http://` to the TLS port.

## 4. Reverse proxy and nginx

**Understand:** a reverse proxy sits in front of your apps: it terminates TLS, routes requests, and is where most 502 and 504 errors come from. A forward proxy is the opposite: it acts for the client (corporate proxies, the proxies you rotate when scraping).

**Build:** from here on, `node:http` is allowed.

- Two backends: web on 3001, JSON API on 3002. The API logs client IP, `Host`, `X-Forwarded-For`, `X-Forwarded-Proto` and `X-Request-Id`.
- `proxy/proxy.ts` (about 80 lines) on 8080: `/api/*` to 3002, everything else to 3001; stream bodies with `pipe`; add forwarded headers and a fresh `X-Request-Id`; 502 when the backend refuses, 504 after 5 seconds.
- Replace it with **nginx running in Docker** (`docker run` with your config mounted, or a tiny Compose file): same routing, TLS termination on 443 with your mkcert certificate, `proxy_set_header` for `Host` and forwarded headers, explicit connect and read timeouts, `$request_id` passed through.

**Junior trap:** buffer the whole body in memory, forward no `Host` or `X-Forwarded-*` headers, set no timeouts.

**Why it bites:** big uploads fill memory; the app generates links with its internal address or `http` instead of `https`; every client IP looks like `127.0.0.1`, so logging and rate limiting break; a hung backend holds connections forever.

**Senior way:** stream bodies, set forwarded headers at the edge and trust them only from the proxy (Express calls this `trust proxy`), set explicit timeouts on every hop, generate request IDs once at the edge.

**Shortcut is fine when:** on Vercel or a similar platform, the platform is your reverse proxy and you don't configure one.

**Break it:** stop the API (502), add a 10-second sleep (504). Compare your proxy and nginx, and find the matching nginx error-log lines. Push a 50 MB upload through your Node proxy and confirm memory stays flat.

**Read real code:** in the `node-http-proxy` repo, find where the `X-Forwarded-*` headers get added. Notice how little code it is.

## 5. Cookies and sessions

**Understand:** HTTP is stateless; cookies let the server recognize the next request. A cookie's attributes decide when the browser sends it, and when it silently doesn't.

**Build:** keep everything on one origin through nginx (`https://booking.test/api/...`) so CORS can't interfere yet.

- `POST /api/login` (hardcoded user): random session ID, stored in an in-memory `Map` with an expiry, set as `sid` with `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, `Max-Age=3600`. New ID on every login.
- `GET /api/me` returns the user or 401. `POST /api/logout` destroys the session server-side and clears the cookie.
- A small page with Log in, Who am I and Log out buttons.

**Junior trap:** token in `localStorage`, cookies without `HttpOnly` and `Secure`, `SameSite=None` everywhere when something doesn't send.

**Why it bites:** any script on the page (including a compromised npm package) can read `localStorage` and non-`HttpOnly` cookies. Without `Secure`, the cookie can travel over plain HTTP. `SameSite=None` makes the browser attach the cookie to requests started by other sites, which reopens CSRF. Reusing session IDs allows session fixation.

**Senior way:** server-side session, `HttpOnly` + `Secure` + `SameSite=Lax`, fresh ID at login, real expiry, logout that destroys the session on the server.

**Shortcut is fine when:** token-in-storage is common and sometimes deliberate (SPAs calling third-party APIs, mobile-first backends, strict Content Security Policy in place). Know the trade-off instead of following either side by habit.

**Break it:** make the cookie fail three ways and find each reason in DevTools: load over plain `http://`; set `Path=/admin`; set `Domain=evil.test`. Then replay a logged-out cookie with `curl` and confirm 401.

**Read real code:** in the `cookie` package (jshttp), read the `serialize` function and see which attribute values it rejects.

## 6. CORS

**Understand:** CORS is the browser protecting its user, not the server protecting itself. The server only tells the browser which other origins may read its responses.

**Build:**

- Move the API to its own origin, `https://api.booking.test` (a second nginx server block). The page on `https://booking.test` calls it with `credentials: 'include'`.
- Get these working one by one, watching the Network tab: a plain `GET /me` (no preflight), `POST /login` with JSON (preflight), a `PATCH /me` that changes a display name, and any request with a custom `X-Request-Id` header.
- Write CORS yourself, no package: an origin allowlist, echo `Origin` only when allowed, `Vary: Origin`, preflight answers with allowed methods, headers and `Access-Control-Max-Age`, and `Access-Control-Allow-Credentials: true`.
- Serve a page from `https://evil.test` that tries the same calls. Then call the API with plain `curl` and notice it just works.

**Junior trap:** `Access-Control-Allow-Origin: *`, or a package that echoes any origin with credentials, or Chrome launched with web security off.

**Why it bites:** browsers reject `*` with credentials, so people echo every origin back with credentials allowed, and now any site a logged-in user visits can call your API as them and read the response. Missing `Vary: Origin` lets a CDN serve one origin's CORS headers to another, causing errors that come and go.

**Senior way:** an explicit allowlist, credentials only where needed, `Vary: Origin`, cached preflights. Often better still: avoid CORS completely with one origin behind the reverse proxy, exactly like your concept-5 setup.

**Shortcut is fine when:** `*` is correct for public, unauthenticated resources like open data or fonts.

**Break it:** drop `X-Request-Id` from the allowed headers; make `OPTIONS` return 500; send `*` with credentials. Map each console error to the header that caused it.

**Read real code:** in the `cors` package (expressjs), see how it handles an array of allowed origins and when it adds `Vary`. Compare with yours.

## 7. Tracing every hop (practice throughout, finish with the drill)

**Understand:** debugging is narrowing a failure to one hop using evidence, not guesses.

**Build:**

- Request IDs everywhere: nginx logs `$request_id`, the API logs one JSON line per request (timestamp, requestId, method, path, status, durationMs, clientIp), responses return `X-Request-Id`.
- `trace.md`: follow one real request through every hop with real numbers: DevTools timing (DNS, connect, TLS, waiting, download), the nginx log line and the API log line, matched by ID.
- Wireshark on loopback: capture a request to your plain HTTP server (readable) and to `https://booking.test` (not readable). Keep both screenshots.
- Six failure switches, each turned on by one env var or config change: wrong hosts entry, certificate missing a hostname, API stopped (502), slow API (504), cookie with the wrong `Path`, origin missing from the CORS allowlist.

**Junior trap:** read the UI error, search it, try fixes until it goes away.

**Senior way:** start at the client and move inward, one hop at a time, with the right tool for each: hosts file and `dig`, then `curl -v` for TCP and TLS, then nginx logs, then app logs by request ID, with DevTools for cookies and CORS. Stop at the first hop that looks wrong and prove it.

**The drill:** have someone (or a coin, or stream chat) turn on a random switch while you're not looking, then diagnose it out loud. Target: under 5 minutes for any of the six. Each one goes into `FAILURES.md`.

---

## Optional: put it on AWS

Only after concepts 1-7 work locally, and only after your budget alert exists.

- Launch the smallest free-tier-eligible EC2 instance, install Docker, and run your nginx + Node setup there.
- If you have a domain (or use a free dynamic DNS subdomain), point it at the instance and get a real certificate from Let's Encrypt instead of mkcert. Compare that chain with your local one.
- Open only ports 22 (your IP only), 80 and 443 in the security group, and explain why.
- Tear it all down at the end, including any Elastic IP, and check Billing.

## Done when you can

**Do:**

- [ ] Serve `https://booking.test` and `https://api.booking.test` through nginx in Docker with no browser warnings
- [ ] Log in, check the session and log out across two origins with correct cookies and CORS
- [ ] Diagnose any of the six failure switches in under 5 minutes
- [ ] Show one request's full trace with real timings

**Explain, in your own words, out loud:**

- [ ] Why one `data` event isn't one request
- [ ] Why `dig` and the browser can disagree about a hostname
- [ ] What `curl -k` turns off and why that's dangerous
- [ ] The difference between a 502 and a 504, and where you look first for each
- [ ] Why `HttpOnly` alone doesn't make a session safe
- [ ] What CORS protects, given that `curl` ignores it

## Out of scope this week

Express or any framework (beyond reading their code), databases, password hashing, JWT, CSRF tokens, Docker beyond running nginx, load balancing, caching at the proxy, chunked transfer encoding (a stretch goal if you're curious). If something on this list pulls at you, park it in `PROGRESS.md` via the tutor.

## Streams this week

Concept stream ideas, pick 2-3:

- HTTP is just text: a web server on a raw TCP socket
- Forward vs reverse proxy: built one in 80 lines, then replaced it with nginx
- Cookies and CORS: why your fetch fails and what the browser is really protecting
- Live failure drill: chat picks the bug, you debug it out loud

Two ways you could teach a concept, use either or neither:

- **Problem first:** show the failure, ask "why did that happen?", then build up the concept that explains it.
- **Draw then prove:** sketch the hops in Excalidraw, predict what will happen, then run it and see whether your prediction held.

Portfolio video candidate: "I broke the web six ways and debugged every one," built on `FAILURES.md` and `trace.md`.

## Interview questions for the tutor to use

- What happens when you type a URL and press Enter? Go as deep as you can.
- How does a server know where an HTTP request body ends?
- What's the difference between a forward and a reverse proxy? Where have you used each?
- A user says the site works for them but not for a colleague. How do you investigate?
- Sessions in cookies vs tokens in `localStorage`: what are the trade-offs?
- Why does a preflight request happen, and how would you reduce how often it happens?

## Python bonus (only if you finish early)

- Rebuild the concept-1 server with `asyncio.start_server` and compare buffering and keep-alive in each language.
- Write a tiny forward proxy in Python and route a simple scraping script through it, logging every request it sends.