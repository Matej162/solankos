/**
 * Vercel Cron → GitHub Actions (5 December 2026). GitHub's own schedule is unreliable (2.7 h and 12.5 h late, one evening
 * skipped), so Vercel calls this route at 18:17 UTC (vercel.json) and it starts the daily workflow by workflow_dispatch.
 * GitHub's 18:17 schedule was removed (6 December 2026); its 21:13 fallback captures only when the covered time ended over
 * 26 h ago, and this run always captures from where it ended (scripts/pulse/windows.ts, 8 December 2026).
 *
 * Environment (Vercel → Settings → Environment Variables, entered by Matej, never printed):
 *   CRON_SECRET            Vercel sends it as "Authorization: Bearer …" on cron calls; anything else gets 401
 *   GITHUB_DISPATCH_TOKEN  fine-grained token, repository solankos (renamed from solana-pulse) only, Actions: read and write
 */
export const dynamic = "force-dynamic";

const REPO = "Matej162/solankos"; // renamed from solana-pulse on 14 December 2026
const WORKFLOW = "daily.yml";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const token = process.env.GITHUB_DISPATCH_TOKEN;
  if (!token) return Response.json({ ok: false, error: "GITHUB_DISPATCH_TOKEN is not set" }, { status: 500 });
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28", "content-type": "application/json", "user-agent": "solana-pulse-cron" },
    body: JSON.stringify({ ref: "master", inputs: { mode: "daily" } }),
    cache: "no-store",
  });
  /* 204 = dispatched; the body of an error is GitHub's message (it never contains the token) */
  const detail = r.status === 204 ? null : (await r.text()).slice(0, 300);
  console.log(`cron daily: GitHub dispatch ${r.status}`);
  return Response.json({ ok: r.status === 204, status: r.status, detail, at: new Date().toISOString() }, { status: r.status === 204 ? 200 : 502 });
}
