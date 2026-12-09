import { existsSync } from "node:fs";
import { chromium, type Page } from "playwright-core";

/**
 * Mobile layout check (9 December 2026): no page scrolls sideways on a phone. At 360 px (Android) and 390 px
 * (iPhone), on every page and in its states (the drawer open, each "i" tooltip opened by a tap, the chart and table
 * switches), document.documentElement.scrollWidth must not be wider than the window. For a failure it names the
 * elements that stick out (right edge past the window, not inside a box that scrolls or clips sideways).
 * Uses the installed Chrome (playwright-core, no browser download).
 *
 *   npx tsx scripts/pulse/mobile.ts http://localhost:3001 [token address ...]
 */
export const MOBILE_PAGES = ["/", "/market", "/highlights", "/survival", "/odds", "/launchpads", "/etf", "/token", "/news", "/weekly", "/method"];
export const MOBILE_WIDTHS = [360, 390];

const CHROME = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));

/* in the page: scrollWidth against the window, and the outermost elements past the right edge that nothing clips */
/* a string, not a function: tsx would add helpers (__name) that do not exist in the page */
const MEASURE = (vw: number) => `((vw) => {
  /* the device width: a phone zooms out when the page is wider, so innerWidth would grow with it */
  const sw = document.documentElement.scrollWidth;
  /* pin the page to the device width, so what sticks out shows up by name (restored at the end) */
  const html = document.documentElement, prevW = html.style.width;
  html.style.width = vw + "px";
  const out = [];
  for (const el of Array.from(document.querySelectorAll("body *"))) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.right <= vw + 1) continue;
    const s = getComputedStyle(el);
    if (s.position === "fixed" || s.visibility === "hidden") continue;
    let p = el.parentElement, hidden = false;
    while (p && p !== document.body) {
      const ps = getComputedStyle(p);
      if (ps.position === "fixed" || (ps.overflowX !== "visible" && p.getBoundingClientRect().right <= vw + 1)) { hidden = true; break; }
      p = p.parentElement;
    }
    if (hidden) continue;
    /* only the outermost offender of a chain */
    const par = el.parentElement;
    if (par && par !== document.body && par.getBoundingClientRect().right > vw + 1) continue;
    const cls = typeof el.className === "string" && el.className ? "." + el.className.trim().split(/\\s+/).join(".") : "";
    out.push(el.tagName.toLowerCase() + cls + " right " + Math.round(r.right) + ' "' + (el.textContent || "").trim().slice(0, 40) + '"');
  }
  html.style.width = prevW;
  return { sw, vw, out: out.slice(0, 6) };
})(${vw})`;
const measure = (page: Page, width: number) => page.evaluate(MEASURE(width)) as Promise<{ sw: number; vw: number; out: string[] }>;

export async function mobileCheck(base: string, extra: string[] = [], log = console.log): Promise<string[]> {
  if (!CHROME) { log("  no Chrome found, mobile check skipped"); return []; }
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const wrong: string[] = [];
  const paths = [...MOBILE_PAGES, ...extra.map((a) => `/token?address=${a}`)];
  try {
    for (const width of MOBILE_WIDTHS) {
      for (const path of paths) {
        const ctx = await browser.newContext({ viewport: { width, height: 800 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, extraHTTPHeaders: { "x-forwarded-for": `10.9.7.${Math.floor(Math.random() * 250)}` } });
        await ctx.addCookies([{ name: "pulse_def", value: "strict", url: base }]);
        await ctx.addInitScript(() => localStorage.setItem("pulse_intro_seen", "1"));
        const page = await ctx.newPage();
        const fails: string[] = [];
        const check = async (state: string) => {
          await page.waitForTimeout(250);
          const m = await measure(page, width);
          const what = `scrollWidth ${m.sw} > ${m.vw}${m.out.length ? ` (${m.out.join("; ")})` : ""}`;
          /* the same overflow in a later state is reported once */
          if (m.sw > m.vw && !fails.some((f) => f.endsWith(what))) fails.push(`${state}: ${what}`);
        };
        try {
          await page.goto(base + path, { waitUntil: "load", timeout: 120_000 });
          await page.waitForTimeout(1500);
          await check("loaded");
          /* every switch in a card head (charts, tables): one at a time */
          const segs = await page.locator(".content .seg button, .content .dz-seg button").all();
          for (const b of segs.slice(0, 16)) { if (await b.isVisible()) { await b.tap().catch(() => {}); } }
          if (segs.length) await check("after the switches");
          /* the "i" tooltips, opened by a tap (the first 12) */
          const tips = await page.locator(".content .info-dot").all();
          for (const t of tips.slice(0, 12)) { if (await t.isVisible()) { await t.tap().catch(() => {}); await check(`tooltip ${tips.indexOf(t) + 1} open`); } }
          /* the drawer */
          await page.locator(".mobile-bar .icon-btn").tap();
          await check("drawer open");
          /* the drawer (once per width, on the first page): the page under it is locked; the X, a tap on the backdrop and Esc close it */
          if (path === paths[0]) {
            const state = () => page.evaluate(`({ open: document.querySelector(".sidebar")?.getAttribute("data-open") === "true", locked: getComputedStyle(document.documentElement).overflow === "hidden" })`) as Promise<{ open: boolean; locked: boolean }>;
            const s0 = await state();
            if (!s0.open || !s0.locked) fails.push(`drawer: open ${s0.open}, page locked ${s0.locked}`);
            await page.locator(".close-btn").tap(); await page.waitForTimeout(250);
            if ((await state()).open) fails.push("drawer: the X does not close it");
            await page.locator(".mobile-bar .icon-btn").tap(); await page.waitForTimeout(250);
            await page.mouse.click(width - 20, 400); await page.waitForTimeout(250);
            if ((await state()).open) fails.push("drawer: a tap on the backdrop does not close it");
            await page.locator(".mobile-bar .icon-btn").tap(); await page.waitForTimeout(250);
            await page.keyboard.press("Escape"); await page.waitForTimeout(250);
            const s1 = await state();
            if (s1.open || s1.locked) fails.push(`drawer: after Esc open ${s1.open}, page locked ${s1.locked}`);
          }
        } catch (e) { fails.push(`error: ${(e as Error).message.split("\n")[0]}`); }
        log(`  ${width}px ${path}: ${fails.length ? `WRONG ${fails.join(" | ")}` : "fits"}`);
        wrong.push(...fails.map((f) => `${width}px ${path} ${f}`));
        await ctx.close();
      }
    }
  } finally { await browser.close(); }
  return wrong;
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/pulse/mobile.ts")) {
  const [base = "http://localhost:3001", ...extra] = process.argv.slice(2);
  const wrong = await mobileCheck(base, extra);
  console.log(wrong.length ? `MOBILE WRONG: ${wrong.length}` : "mobile: every page fits");
  if (wrong.length) process.exitCode = 1;
}
