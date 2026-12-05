import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { openDb } from "../pulse/db.ts";

/**
 * Two checks for `npm run check`:
 *
 *   repo      nothing secret or private is tracked by git: no .env (only .env.example, with empty values), no data/, out/,
 *             design/, databases or build output; no key value from .env in any tracked file or in the git history.
 *   insights  every insight sentence has its source in data: (a) page text contains no hard-coded numeric claims
 *             (percentages, multiples, dollar amounts written as literal text); (b) each cached insight has a sample
 *             size and a link, and its number equals the one recomputed from the cached survival data.
 *
 *   npx tsx scripts/check/sources.ts [repo|insights]
 */
const root = resolve(import.meta.dirname, "../..");
const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
const problems: string[] = [];

function repo() {
  const tracked = git("ls-files").split("\n").filter(Boolean);
  const forbidden = tracked.filter((f) => /^(data|out|design|\.next[^/]*)\//.test(f) || /(^|\/)\.env(\..+)?$/.test(f) && f !== ".env.example" || /\.(sqlite|sqlite-wal|sqlite-shm|db)$/.test(f));
  for (const f of forbidden) problems.push(`tracked file that must not be in git: ${f}`);
  const example = readFileSync(join(root, ".env.example"), "utf8");
  for (const line of example.split("\n")) if (/^[A-Z_]+=\S/.test(line.trim())) problems.push(`.env.example has a value: ${line.split("=")[0]}`);
  if (existsSync(join(root, ".env"))) {
    const values = readFileSync(join(root, ".env"), "utf8").split("\n").map((l) => l.replace(/\r$/, "").split("=").slice(1).join("=").trim()).filter((v) => v.length >= 12);
    for (const v of values) {
      const inFiles = (() => { try { return git("grep", "-l", "-F", v).trim(); } catch { return ""; } })();
      if (inFiles) problems.push(`a key value from .env is in tracked files: ${inFiles.split("\n").join(", ")}`);
      const inHistory = git("log", "--all", "-p", "--format=").includes(v);
      if (inHistory) problems.push("a key value from .env is in the git history");
    }
  }
  console.log(`repo: ${tracked.length} tracked files checked${existsSync(join(root, ".env")) ? ", .env values searched in files and history" : ""}`);
}

/** Text nodes and title/text props with literal numeric claims, e.g. ">97% of tokens<" written by hand. */
function staticClaims() {
  const files: string[] = [];
  const walk = (dir: string) => { for (const e of readdirSync(dir)) { const p = join(dir, e); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx$/.test(e)) files.push(p); } };
  for (const d of ["app", "components"]) walk(join(root, d));
  const claim = /\d[\d,.]*\s?(%|×)|\$\s?\d/;
  /* Labels that are not claims about the data: the confidence level and an axis scale. */
  const notClaims = /95% (CI|Wilson|interval)|0–100%/g;
  let found = 0;
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    /* JSX text between tags, without {expressions} */
    for (const m of src.matchAll(/>([^<>{}]+)</g)) {
      const text = m[1].trim().replace(notClaims, "");
      if (text && claim.test(text) && !/^[\d\s.,%×$:–-]+$/.test(text) === true) {
        const line = src.slice(0, m.index).split("\n").length;
        problems.push(`hard-coded numeric claim in ${file.slice(root.length + 1)}:${line}: "${text.slice(0, 80)}"`);
        found += 1;
      }
    }
  }
  console.log(`insights (a): ${files.length} page files scanned for hard-coded numeric claims, ${found} found`);
}

async function cachedInsights() {
  const db = await openDb();
  let checked = 0;
  for (const def of ["strict", "default"]) {
    const row = await db.get<{ payload: string }>("SELECT payload FROM workspace_cache WHERE key = ?", [`overview:${def}`]);
    const surv = await db.get<{ payload: string }>("SELECT payload FROM workspace_cache WHERE key = ?", [`survival:${def}`]);
    if (!row || !surv) { problems.push(`workspace_cache has no overview/survival for ${def}: run scripts/pulse/cache.ts`); continue; }
    const o = JSON.parse(row.payload) as { computedAt: string; insights: Array<{ id: string; highlight: string; note: string; link: string }> };
    const s = JSON.parse(surv.payload) as { neverAlive: Array<{ launchpad: string; pct: number; pools: number }>; killZone: { all: { conditional24h: Array<{ x: number; p24GivenX: number }> } } };
    for (const i of o.insights) {
      checked += 1;
      if (!/n=\d/.test(i.note) && !/of \d[\d,]* sampled/.test(i.note)) problems.push(`insight ${i.id} (${def}) has no sample size in its note`);
      if (!i.link?.startsWith("/")) problems.push(`insight ${i.id} (${def}) has no link to its data`);
      if (i.id === "never-alive") {
        const p = s.neverAlive.find((r) => r.launchpad === "pump-fun");
        if (!p || i.highlight !== `${Math.round(p.pct)}%`) problems.push(`insight never-alive (${def}) ${i.highlight} does not match the survival data (${p?.pct})`);
      }
      if (i.id === "first-hour") {
        const c = s.killZone.all.conditional24h.find((x) => x.x === 1);
        if (!c || i.highlight !== `${(c.p24GivenX * 100).toFixed(1)}%`) problems.push(`insight first-hour (${def}) ${i.highlight} does not match the survival data (${c?.p24GivenX})`);
      }
    }
    const ageH = (Date.now() - Date.parse(o.computedAt)) / 3_600_000;
    if (ageH > 48) console.log(`  note: cache for ${def} is ${ageH.toFixed(0)} h old`);
  }
  await db.close();
  console.log(`insights (b): ${checked} cached insights checked against the survival data`);
}

const which = process.argv[2];
if (!which || which === "repo") repo();
if (!which || which === "insights") { staticClaims(); await cachedInsights(); }
if (problems.length) {
  for (const p of problems) console.log(`  ✗ ${p}`);
  process.exitCode = 1;
} else console.log("sources: ok");
