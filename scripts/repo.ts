#!/usr/bin/env bun
/**
 * Repo helper. Zero dependencies — runs with Bun.
 *
 *   bun run index            regenerate the auto sections of README.md
 *   bun run day [n]          create log/day-NN.md for the next (or given) roadmap day
 *   bun run topic <name>     create learn/<name>/ from the topic template
 *   bun run project <name>   create projects/<name>/ from the project template
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const p = (...parts: string[]) => join(ROOT, ...parts);
const read = (file: string) => readFileSync(p(file), "utf8");

// ---------- parsing helpers ----------

type Meta = Record<string, string | string[]>;

function frontMatter(md: string): Meta {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const meta: Meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([\w-]+):\s*(.*)$/);
    if (!kv) continue;
    const value = kv[2].trim();
    meta[kv[1]] = value.startsWith("[")
      ? value.slice(1, -1).split(",").map((s) => s.trim()).filter(Boolean)
      : value;
  }
  return meta;
}

const str = (v: Meta[string] | undefined) => (Array.isArray(v) ? v.join(", ") : v ?? "");

type Week = { n: number; title: string; links: string[]; days: { n: number; done: boolean }[] };

function roadmap(): Week[] {
  const weeks: Week[] = [];
  for (const line of read("ROADMAP.md").split(/\r?\n/)) {
    const w = line.match(/^## Week (\d+) — (.+)$/);
    if (w) weeks.push({ n: +w[1], title: w[2].trim(), links: [], days: [] });
    const cur = weeks.at(-1);
    if (!cur) continue;
    if (line.startsWith("Topic:")) cur.links = [...line.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1].replace(/\/+$/, ""));
    const d = line.match(/^- \[([ xX])\] Day (\d+)/);
    if (d) cur.days.push({ n: +d[2], done: d[1] !== " " });
  }
  return weeks;
}

function subdirs(dir: string): string[] {
  if (!existsSync(p(dir))) return [];
  return readdirSync(p(dir), { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith("."))
    .map((e) => e.name)
    .sort();
}

function lastUpdated(path: string): string {
  const r = Bun.spawnSync(["git", "log", "-1", "--format=%cs", "--", path], { cwd: ROOT });
  return r.stdout.toString().trim() || "uncommitted";
}

const pad = (n: number) => String(n).padStart(2, "0");
const titleCase = (slug: string) => slug.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
const fill = (tpl: string, vars: Record<string, string>) =>
  tpl.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? "");

function logDays(): number[] {
  if (!existsSync(p("log"))) return [];
  return readdirSync(p("log"))
    .map((f) => f.match(/^day-(\d+)\.md$/)?.[1])
    .filter(Boolean)
    .map(Number)
    .sort((a, b) => a - b);
}

// ---------- index ----------

function sectionNow(): string {
  const weeks = roadmap();
  const all = weeks.flatMap((w) => w.days);
  const done = all.filter((d) => d.done).length;
  const next = all.find((d) => !d.done);
  const week = weeks.find((w) => w.days.some((d) => d.n === next?.n));
  const filled = Math.round((done / all.length) * 20);
  const bar = "█".repeat(filled) + "░".repeat(20 - filled);
  const logs = logDays();
  const lastLog = logs.at(-1);

  const lines = [`**90-day roadmap:** \`${bar}\` ${done}/${all.length} days`, ""];
  if (week && next) {
    const topics = week.links.map((l) => `[\`${l}/\`](${l}/)`).join(" · ");
    lines.push(`**Now:** Week ${week.n} — ${week.title} · Day ${next.n} · ${topics}`, "");
  } else {
    lines.push("**Roadmap complete.** 🎉", "");
  }
  lines.push(
    lastLog
      ? `**Resume from:** [\`log/day-${pad(lastLog)}.md\`](log/day-${pad(lastLog)}.md)`
      : "**Resume from:** no log yet — run `bun run day`",
  );
  return lines.join("\n");
}

function sectionTopics(): string {
  const weekOf = new Map<string, number[]>();
  for (const w of roadmap())
    for (const l of w.links) weekOf.set(l, [...(weekOf.get(l) ?? []), w.n]);

  const rows = subdirs("learn").map((name) => {
    const file = join("learn", name, "README.md");
    const meta = existsSync(p(file)) ? frontMatter(read(file)) : {};
    const weeks = weekOf.get(`learn/${name}`);
    const roadmapCol = weeks ? `wk ${weeks.join(", ")}` : str(meta.roadmap) || "—";
    return `| [${str(meta.title) || name}](learn/${name}/) | ${str(meta.status) || "—"} | ${str(meta.tags) || "—"} | ${roadmapCol} | ${lastUpdated(`learn/${name}`)} |`;
  });
  if (!rows.length) return "_No topics yet — `bun run topic <name>`._";
  return ["| Topic | Status | Tags | Roadmap | Updated |", "|---|---|---|---|---|", ...rows].join("\n");
}

function sectionProjects(): string {
  const rows = subdirs("projects").map((name) => {
    const file = join("projects", name, "README.md");
    const meta = existsSync(p(file)) ? frontMatter(read(file)) : {};
    return `| [${str(meta.title) || name}](projects/${name}/) | ${str(meta.description) || "—"} | ${str(meta.stack) || "—"} | ${str(meta.status) || "—"} |`;
  });
  if (!rows.length) return "_No projects yet — `bun run project <name>`._";
  return ["| Project | What it is | Stack | Status |", "|---|---|---|---|", ...rows].join("\n");
}

function index() {
  let readme = read("README.md");
  const sections: Record<string, () => string> = {
    now: sectionNow,
    topics: sectionTopics,
    projects: sectionProjects,
  };
  for (const [name, render] of Object.entries(sections)) {
    const re = new RegExp(`(<!-- AUTO:${name} -->)[\\s\\S]*?(<!-- /AUTO:${name} -->)`);
    if (!re.test(readme)) {
      console.warn(`README.md has no <!-- AUTO:${name} --> markers; skipped.`);
      continue;
    }
    readme = readme.replace(re, `$1\n${render()}\n$2`);
  }
  writeFileSync(p("README.md"), readme);
  console.log("README.md updated.");
}

// ---------- scaffolding ----------

function day(arg?: string) {
  const n = arg ? Number(arg) : (logDays().at(-1) ?? 0) + 1;
  if (!Number.isInteger(n) || n < 1 || n > 90) throw new Error(`Day must be 1–90, got "${arg ?? n}".`);
  const file = `log/day-${pad(n)}.md`;
  if (existsSync(p(file))) return console.log(`${file} already exists.`);

  const week = roadmap().find((w) => w.days.some((d) => d.n === n));
  mkdirSync(p("log"), { recursive: true });
  writeFileSync(
    p(file),
    fill(read("_templates/day.md"), {
      day: String(n),
      week: String(week?.n ?? "?"),
      week_title: week?.title ?? "",
      date: new Date().toISOString().slice(0, 10),
      topic_link: (week?.links ?? []).map((l) => `[\`${l}/\`](../${l}/)`).join(" · "),
    }),
  );
  console.log(`Created ${file}`);
  index();
}

function scaffold(kind: "topic" | "project", name?: string) {
  if (!name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name))
    throw new Error(`Usage: bun run ${kind} <kebab-case-name>`);
  const dir = kind === "topic" ? `learn/${name}` : `projects/${name}`;
  const file = `${dir}/README.md`;
  if (existsSync(p(file))) return console.log(`${file} already exists.`);
  mkdirSync(p(dir), { recursive: true });
  writeFileSync(p(file), fill(read(`_templates/${kind}.md`), { title: titleCase(name) }));
  console.log(`Created ${file}`);
  if (kind === "project")
    console.log("Tip: if a scaffolder (create-next-app, etc.) overwrites README.md, re-add the front-matter block.");
  index();
}

// ---------- cli ----------

const [cmd, arg] = process.argv.slice(2);
try {
  switch (cmd) {
    case "index": index(); break;
    case "day": day(arg); break;
    case "topic": scaffold("topic", arg); break;
    case "project": scaffold("project", arg); break;
    default:
      console.log("Commands: index | day [n] | topic <name> | project <name>");
      process.exit(cmd ? 1 : 0);
  }
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
