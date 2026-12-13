import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

/**
 * `npm run check`: everything that must pass before a push or a deploy (Matej, 2 December 2026).
 *
 *   types      tsc on the web app and on the daily jobs
 *   lint       ESLint on app/, components/, lib/
 *   tests      calculations (lifetime, Kaplan–Meier, Wilson, lottery rule, ETF "not published") and the storage layer
 *              on SQLite and Postgres (pglite); Token report fate (lib/core/fate.test.ts)
 *   sources    no secrets or private folders in git (files and history); no hard-coded numeric claims in page text;
 *              cached insights match the data they come from
 *   build      next build into .next-check (separate from the dev server's .next, so `npm run dev` can keep running)
 *
 *   npm run check            all
 *   npm run check -- fast    all but the build
 */
const root = resolve(import.meta.dirname, "../..");
const node = process.execPath;
const bin = (name: string) => resolve(root, "node_modules", name);
const fast = process.argv.includes("fast");

const steps: Array<[string, string[], Record<string, string>?]> = [
  ["types: app", [bin("typescript/bin/tsc"), "--noEmit", "-p", "tsconfig.json"]],
  ["types: jobs", [bin("typescript/bin/tsc"), "--noEmit", "--allowImportingTsExtensions", "--module", "nodenext", "--target", "es2023", "--types", "node", "--skipLibCheck", "scripts/pulse/*.ts", "scripts/check/*.ts"]],
  ["lint", [bin("eslint/bin/eslint.js"), "app", "components", "lib"]],
  ["tests: calculations", [bin("tsx/dist/cli.mjs"), "scripts/check/compute.test.ts"]],
  ["tests: fate", [bin("tsx/dist/cli.mjs"), "lib/core/fate.test.ts"]],
  ["tests: storage", [bin("tsx/dist/cli.mjs"), "scripts/pulse/store.test.ts"]],
  ["sources: repo", [bin("tsx/dist/cli.mjs"), "scripts/check/sources.ts", "repo"]],
  ["sources: insights", [bin("tsx/dist/cli.mjs"), "scripts/check/sources.ts", "insights"]],
  ...(fast ? [] : [["build", [bin("next/dist/bin/next"), "build"], { NEXT_DIST_DIR: ".next-check" }] as [string, string[], Record<string, string>]]),
];

const results: Array<{ name: string; ok: boolean; seconds: number }> = [];
for (const [name, args, env] of steps) {
  const started = Date.now();
  /* The types step for jobs passes a glob: expand it through the shell-free way tsc accepts (files listed by git). */
  const expanded = args.flatMap((a) => (a.includes("*") ? spawnSync("git", ["ls-files", a], { cwd: root, encoding: "utf8" }).stdout.split("\n").filter(Boolean) : [a]));
  const r = spawnSync(node, expanded, { cwd: root, encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
  const ok = r.status === 0;
  results.push({ name, ok, seconds: (Date.now() - started) / 1000 });
  console.log(`${ok ? "✓" : "✗"} ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  if (!ok) console.log(`${r.stdout ?? ""}${r.stderr ?? ""}`.split("\n").slice(-40).join("\n"));
}
const failed = results.filter((r) => !r.ok);
console.log(failed.length ? `\ncheck FAILED: ${failed.map((f) => f.name).join(", ")}` : `\ncheck passed (${results.length} steps)`);
process.exitCode = failed.length ? 1 : 0;
