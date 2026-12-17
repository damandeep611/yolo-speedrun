# yolo-speedrun

My learning repo: full-stack, backend/infra, and AI applications. Everything I study or build lives here.

<!-- AUTO:now -->
**90-day roadmap:** `░░░░░░░░░░░░░░░░░░░░` 0/90 days

**Now:** Week 1 — How the web actually works · Day 1 · [`learn/web-fundamentals/`](learn/web-fundamentals/)

**Resume from:** [`log/day-01.md`](log/day-01.md)
<!-- /AUTO:now -->

## Where does new work go?

| If it's… | Put it in | Shortcut |
|---|---|---|
| Studying a concept or tool: notes, snippets, small demos | [`learn/<topic>/`](learn/) | `bun run topic <name>` |
| A real app I'd run or deploy, **including every AI app/agent** | [`projects/<name>/`](projects/) | `bun run project <name>` |
| Today's progress on the 90-day roadmap | [`log/day-NN.md`](log/) | `bun run day` |
| Reusable AI stuff: skills, agent rules, prompts, scripts | [`ai-toolkit/`](ai-toolkit/) | — |
| A link, video or paper worth keeping | [`resources/`](resources/) | — |

**Rules**

- `learn/` is **flat**, with one folder per topic. Areas like "backend" or "infra" go in the README `tags`, never in the folder path.
- Use kebab-case for every folder and file name. Use numbered prefixes (`01-`, `02-`) only when order matters.
- Every topic and project has a `README.md` with front-matter (`title`, `tags`, `status`). The tables below are generated from it.
- Statuses for topics are `planned`, `learning` and `done`. Projects are `building`, `shipped` or `archived`.

## Daily loop

```bash
bun run day       # creates log/day-NN.md, prefilled with this week's topic
# …work in the linked learn/<topic>/ folder, fill in the log…
# tick the day in ROADMAP.md
bun run index     # refreshes the progress and tables in this README
```

## Topics

<!-- AUTO:topics -->
| Topic | Status | Tags | Roadmap | Updated |
|---|---|---|---|---|
| [Auth & Security](learn/auth-security/) | planned | backend, security | wk 6 | 2026-12-17 |
| [AWS](learn/aws/) | planned | infra, cloud, deployment | wk 11 | 2026-12-17 |
| [Backend & APIs](learn/backend-apis/) | planned | backend, api | wk 2 | 2026-12-17 |
| [Docker](learn/docker/) | planned | infra, containers, devex | wk 3 | 2026-12-17 |
| [Next.js](learn/nextjs/) | planned | frontend, performance | wk 9 | 2026-12-17 |
| [Postgres](learn/postgres/) | planned | backend, database, sql | wk 4 | 2026-12-17 |
| [React](learn/react/) | planned | frontend | wk 7, 8 | 2026-12-17 |
| [Real-time & Queues](learn/realtime-queues/) | planned | backend, websockets, queues, automation | wk 10 | 2026-12-17 |
| [Redis](learn/redis/) | planned | backend, caching | wk 5 | 2026-12-17 |
| [System Design](learn/system-design/) | planned | architecture, scale | wk 12 | 2026-12-17 |
| [TypeScript](learn/typescript/) | planned | language | wk 8 | 2026-12-17 |
| [How the Web Works](learn/web-fundamentals/) | learning | fundamentals, networking, http | wk 1 | 2026-12-17 |
<!-- /AUTO:topics -->

## Projects

<!-- AUTO:projects -->
_No projects yet — `bun run project <name>`._
<!-- /AUTO:projects -->

## More

- [ROADMAP.md](ROADMAP.md): the 13-week full-stack plan
- [resources/](resources/): playlists and links
- [_templates/](_templates/): templates for topic, project and day files
