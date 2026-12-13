import { LaunchpadLabel } from "@/components/LaunchpadMark";
import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { CheckToken } from "@/components/CheckToken";
import { CopyButton } from "@/components/CopyButton";
import { MiniCurve } from "@/components/MiniCurve";
import { TokenLogo } from "@/components/TokenLogo";
import { Faq } from "@/components/Faq";
import { SurvivalChart } from "@/components/SurvivalChart";
import { Info } from "@/components/Tooltip";
import { cached } from "@/lib/server/db";
import { MIN_ALIVE, observedFor } from "@/lib/core/best";
import { ciText, countsText, gridLabel, kOfN, shareOf } from "@/lib/core/outlook";
import { per100, type TraitBand } from "@/lib/core/odds";
import { devBand, devPatternClear, earlyBand, gtBand, momentumBand, socialsBand, traitRow, type TraitRow } from "@/lib/core/token-traits";
import type { Chasing, LotteryRow, Traits } from "@/components/OddsDesign";
import { defFrom, siteUrl } from "@/lib/server/overview";
import { signCard, type TokenCard } from "@/lib/server/og-sign";
import { cache } from "react";
import { allowReport, mintFromCoin, tokenReport, type TokenReport } from "@/lib/server/token";
type Report = Exclude<TokenReport, { error: string }>;
import { launchpadName } from "@/lib/launchpads";
import { dexName } from "@/lib/core/pools";
import { DEFINITIONS, defLabel } from "@/lib/core/survival-rules";
import { FLOW_WINDOWS, HALF_LIFE_MIN_POINTS, priceText } from "@/lib/core/token-metrics";
import { HoldersLine, PriceVolume } from "@/components/TokenCharts";

/* One live read per request (13 December 2026): generateMetadata (the shared-link card) and the page share it, and
 * the per-IP limit counts it once. */
const load = cache(async (address: string, def: "strict" | "default", ip: string) => {
  if (!allowReport(ip)) return null;
  const [r, odds] = await Promise.all([tokenReport(address, def), cached<{ traits: Traits; chasing?: Chasing; lottery?: LotteryRow[] }>(`odds:${def}`)]);
  return { r, odds };
});
const clientIp = async () => (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() || "local";

/* The shared-link card (13 December 2026, Matej): name, launchpad, age, status and the report's main sentence, drawn
 * by app/api/og/token from the signed text in its URL, so the image costs no CoinGecko call. */
export async function generateMetadata({ searchParams }: { searchParams: Promise<{ address?: string; coin?: string }> }): Promise<Metadata> {
  const plain: Metadata = { title: "Token report" };
  const sp = await searchParams;
  const address = sp.address?.trim() || (sp.coin ? await mintFromCoin(sp.coin) : null);
  if (!address) return plain;
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  const got = await load(address, def, await clientIp());
  if (!got || "error" in got.r) return plain;
  const card = cardOf(got.r, derive(got.r, got.odds, def));
  const image = `/api/og/token?${signCard(card)}`;
  return {
    title: `$${card.sym} · Token report`,
    description: card.sentence,
    openGraph: { title: `$${card.sym}: ${card.status} · Solana Pulse token report`, description: card.sentence, images: [{ url: image, width: 1200, height: 630 }] },
    twitter: { card: "summary_large_image", images: [image] },
  };
}
export const dynamic = "force-dynamic";

const hrs = (h: number) => (h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
const pct = (v: number) => (v >= 0.1 ? `${(v * 100).toFixed(0)}%` : `${(v * 100).toFixed(1)}%`);
const usd = (v: number | null) => (v === null ? "–" : v >= 1e9 ? `$${(v / 1e9).toFixed(2)}B` : v >= 1e6 ? `$${(v / 1e6).toFixed(2)}M` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : v >= 1 ? `$${v.toFixed(2)}` : `$${v.toPrecision(3)}`);

/* a card's empty state (Token report v2: a card never disappears) */
const Empty = ({ text }: { text: string }) => <p className="tk2-empty">{text}</p>;

/* "6 h later", "2 days later" */
/* "With X or a website" at the start of a line */
const cap1 = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const later = (h: number) => (h < 48 ? `${h} h` : `${+(h / 24).toFixed(1)} days`);

/* The start page (Matej, 8 December 2026): no calls, everything from the cache (scripts/pulse/cache.ts tokenStart) */
type StartCard = { address: string | null; image: string | null; symbol: string; launchpad: string; createdAt: string; readAt: string; status: "alive" | "dead" | "never"; lifetimeHours: number | null; graduated: boolean };
type Start = { computedAt: string; cards: StartCard[]; fresh: StartCard | null; graduated: StartCard | null };
/* the capture the start page shows (9 December 2026): launch dates of its cards and the latest read, in the "i" */
const utcDay = (iso: string) => new Date(iso).toUTCString().slice(5, 16);
const captureSpan = (cards: StartCard[]) => {
  const t = cards.map((c) => c.createdAt).sort();
  const a = utcDay(t[0]), b = utcDay(t[t.length - 1]);
  return a === b ? a : `${a} – ${b}`;
};
const BONK = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
const STATUS = { alive: "Alive", dead: "Dead", never: "Never alive" } as const;
/* the time of this request (the page is dynamic): ages count from launch to now */
const renderedAt = () => Date.now();

async function Search({ message, def }: { message?: string; def: "strict" | "default" }) {
  const start = await cached<Start>(`token-start:${def}`);
  const now = renderedAt();
  const age = (iso: string) => hrs((now - Date.parse(iso)) / 3_600_000);
  const tries = [
    start?.fresh?.address ? { href: `/token?address=${start.fresh.address}`, symbol: start.fresh.symbol, image: start.fresh.image, note: "fresh pump.fun launch" } : null,
    start?.graduated?.address ? { href: `/token?address=${start.graduated.address}`, symbol: start.graduated.symbol, image: start.graduated.image, note: "graduated pump.fun token" } : null,
    { href: `/token?address=${BONK}`, symbol: "BONK", image: "/logos/bonk.jpg", note: "well-known memecoin" },
  ].filter((x) => x !== null);
  return (
    <div className="content dz">
      <section className="panel panel-pad tk-start">
        <span className="kicker">Token report</span>
        <h1 className="tk-hero">How long will this one live? Check it.</h1>
        <CheckToken hero button="Open report" />
        {message && <p className="err" role="alert" style={{ margin: 0 }}>{message}</p>}
        <div className="tk-try">
          <span className="kicker">Try one</span>
          {tries.map((t) => (
            <Link key={t.href} href={t.href} className="btn tk-try-btn"><TokenLogo src={t.image} symbol={t.symbol} size={18} /><b>{t.symbol}</b><span>{t.note}</span></Link>
          ))}
        </div>
      </section>
      {start && start.cards.length > 0 && (
        <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="section-head"><h2 className="section-title">From our latest sample</h2><Info text={`The newest tokens of our latest random sample (every capture window of the last ~24 h before it, PumpSwap left out): launched ${captureSpan(start.cards)} (UTC), last read ${utcDay(start.cards.reduce((m, c) => (c.readAt > m ? c.readAt : m), start.cards[0].readAt))}. Status at our last read, by the ${defLabel(def)} definition; age from launch to now. Open one for its live report.`} /></div>
          <div className="tk-cards">
            {start.cards.filter((c) => c.address).map((c) => (
              <Link key={c.address} href={`/token?address=${c.address}`} className="tk-card">
                <TokenLogo src={c.image} symbol={c.symbol} size={30} />
                <span className="tk-card-mid"><b className="tk-sym">{`$${c.symbol.replace(/^\$+/, "")}`}</b><span className="tk-lp"><LaunchpadLabel id={c.launchpad} size={12} />{`${c.graduated ? " · graduated" : ""} · ${age(c.createdAt)}`}</span></span>
                <span className={`tk-pill tk-${c.status}`}>{STATUS[c.status]}</span>
              </Link>
            ))}
          </div>
          <span className="src">{`status at our last read · ${defLabel(def)} definition · sample updated ${new Date(start.computedAt).toUTCString().slice(5, 22)} UTC`}</span>
        </section>
      )}
      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <span className="kicker">What you get</span>
        <div className="tk-get">
          <div><b>Status</b><span>Alive, dead or never alive, by the strict or loose definition, from live trades.</span></div>
          <div><b>Half-life and peak</b><span>How fast its hourly volume is fading, and how far below its peak it trades.</span></div>
          <div><b>Flow and holders</b><span>Buyers vs sellers over 5 min to 24 h, holder trend, concentration, mint and freeze.</span></div>
          <div><b>Launch cohort</b><span>For tokens under 7 days: how its launchpad cohort fared from this age on.</span></div>
        </div>
      </section>
      <p className="kpi-sub">Each report is read live (a few CoinGecko calls). Data by CoinGecko API.</p>
    </div>
  );
}

/* What the page and its shared-link card (generateMetadata, app/api/og/token) both say about one report
 * (13 December 2026): the same derivation, written once. */
type Odds = { traits: Traits; chasing?: Chasing; lottery?: LotteryRow[] } | null;
function derive(r: Report, odds: Odds, def: "strict" | "default") {
  const lp = r.launch.launchpadId ? launchpadName(r.launch.launchpadId) : null;
  const cohortName = lp ? `${lp} tokens` : "tokens of this launchpad";
  const s = r.status, v = r.v2;
  const sym = r.symbol.replace(/^\$+/, "");
  const known = r.launch.known;
  const young = known && !r.graduated && r.launch.ageHours < 168;
  /* the cohort card only when there is a cohort: a young, not graduated token of a sampled launchpad (9 December 2026) */
  const hasCohort = young && !!r.cohort;
  const utc = (t: number) => `${new Date(t * 1000).toUTCString().slice(5, 22)} UTC`;
  const day = (t: number) => new Date(t * 1000).toUTCString().slice(5, 16);
  /* otherwise: where it comes from, as a small line under the title; why there is no cohort, in the "i" */
  const origin = hasCohort ? null
    : !known ? { text: `Oldest pool: ${day(r.launch.oldestAt)}`, why: "The launch pool is not among the top pools CoinGecko lists, and old pools often carry the date CoinGecko re-indexed them. So there is no age and no launch cohort to compare with; this is the date of the oldest top pool." }
      : r.graduated ? { text: `pump.fun → PumpSwap, graduated ${utc(r.launch.createdAt)}`, why: "When a pump.fun token graduates it moves to a PumpSwap pool. Most new PumpSwap pools in our sample are not graduated pump.fun tokens, so we don't have a reliable cohort for graduated tokens yet." }
        : { text: `Launched ${utc(r.launch.createdAt)} on ${lp ?? dexName(r.launch.dex)} · ${hrs(r.launch.ageHours)} old`, why: young ? "We don't sample this launchpad yet, so there is no launch cohort to compare with." : "Our launch cohort curves cover the first 7 days after launch; this token is older, so there is no cohort card." };
  const int = (n: number) => n.toLocaleString("en-US");
  /* the outlook (alive tokens only): S(A + h) / S(A) on the cohort's curve, A = the grid hour at its age */
  const ol = r.outlook;
  /* "Will it survive another day?" (13 December 2026, Matej): for a live token on its launchpad's curve, of the tokens
   * alive at its age (grid hour A) how many were alive a day later (lib/server/token.ts dayLater; B is named when the
   * grid has no A + 24 h). Plain counts, written as on Odds (per100); with fewer than MIN_ALIVE alive at A, or no tokens
   * observed that long, "too few". Older than the curve, or no curve: one sentence, no chart and no list. */
  const dl = r.dayLater;
  const inCurve = hasCohort && s.alive && !!dl && dl.from <= r.beyond.lastShown;
  const pastCurve = hasCohort && s.alive && !inCurve;
  const dayOk = !!dl && dl.aliveAtA >= MIN_ALIVE && dl.to !== null && !!dl.n && dl.k !== null;
  const fromWords = dl ? (dl.from === 0 ? `Of ${cohortName} that had a real market` : `Of ${cohortName} still alive at ${gridLabel(dl.from)}`) : "";
  const toWords = dl && dl.to !== null ? (dl.to - dl.from === 24 ? "a day later" : `at ${gridLabel(dl.to)}`) : "";
  const daySentence = dayOk ? `${fromWords}, ${per100({ k: dl!.k!, n: dl!.n! })} were still alive ${toWords}.` : `${fromWords}: too few tokens observed this long yet.`;
  const dayInfo = dl ? `This token is ${hrs(r.launch.ageHours)} old; the curve is read on whole hours, from ${gridLabel(dl.from)}. It has a point every hour to 24 h and then every day${dl.to !== null && dl.to - dl.from !== 24 ? `, so a day after ${gridLabel(dl.from)} is read at ${gridLabel(dl.to)}` : ""}. k of n: of the sampled ${cohortName} alive at ${gridLabel(dl.from)} that were read long enough to reach the later age, how many were still alive then${dayOk ? `: ${kOfN({ k: dl.k!, n: dl.n! })}. ${ciText(shareOf(dl.k!, dl.n!))}` : "."}` : "";
  const beyondKn = (x: { hours: number; k: number; n: number } | null, who: string) => (x ? `in our sample, ${kOfN(x)} ${who} were still alive at ${gridLabel(x.hours)}` : "we have no tokens observed that long yet");
  const beyondSentence = (pastCurve || (!hasCohort && !r.graduated && known && r.launch.ageHours >= 168 && r.launch.launchpadId))
    ? `Older than our curves reach: ${beyondKn(r.beyond.own ?? r.beyond.all, r.beyond.own ? cohortName : "tokens")}.`
    : !hasCohort && !r.graduated && !r.wasGraduated ? `Outside our curves, which follow new launches on the launchpads we sample: ${beyondKn(r.beyond.all, "tokens")}.` : null;

  /* A graduated pump.fun token (13 December 2026, Matej): one sentence from the "after graduation" row of Odds, about
   * graduates, plain k of n as there; a row needs MIN_AFTER graduates. */
  const MIN_AFTER = 10;
  const gradRow = odds?.lottery?.find((l) => l.launchpads.length === 1 && l.launchpads[0] === "pump-fun")?.after ?? null;
  const g2 = gradRow?.reached.find((x) => x.multiple === 2), g10 = gradRow?.reached.find((x) => x.multiple === 10);
  const gradSentence = !r.wasGraduated ? null
    : !gradRow || gradRow.measured < MIN_AFTER ? `Fewer than ${MIN_AFTER} graduates so far.`
      : `Of pump.fun graduates in our sample, ${g2 ? (g2.k ? kOfN(g2) : `none of ${int(g2.n)}`) : "none"} doubled from their first price on the new pool; ${!g10 || g10.k === 0 ? "none" : int(g10.k)} reached 10×.`;

  /* How tokens like this one did: its launch traits in the Odds bands (pump.fun only, as Odds), from this report's own
   * reads. GT Score and developer share were measured on Odds within 24 h of launch and both change later, so they are
   * left out for a token older than 24 h. */
  const lt = r.launchTraits;
  const first24 = r.launch.ageHours < 24;
  const bandsOf = (id: string) => (odds?.traits.traits.find((t) => t.id === id)?.bands ?? []) as TraitBand[];
  const MOM: Record<string, string> = { "Under 1×": "below its first trade", "1–2×": "up 1–2×", "2–5×": "already up 2–5×", "Over 5×": "already up over 5×" };
  const traitRows: TraitRow[] = inCurve && r.launch.launchpadId === "pump-fun" && odds ? [
    first24 && lt.gt !== null ? traitRow({ id: "gt", name: "GT Score", value: String(Math.round(lt.gt)), band: gtBand(lt.gt), bands: bandsOf("gt"), outcome: "ever had a real market", label: (b) => `GT Score ${b === "Under 40" ? "under 40" : b === "70 or higher" ? "70 or higher" : b}` }) : null,
    traitRow({ id: "socials", name: "Socials", value: lt.socials === "xweb" ? "an X account or a website" : "no website, X, Telegram or Discord", band: socialsBand(lt.socials), bands: bandsOf("socials"), outcome: "ever had a real market", label: (b) => (b === "Has X or website" ? "with X or a website" : "with no socials") }),
    lt.early !== null ? traitRow({ id: "early", name: "Early trading", value: `traded in ${lt.early} of its first 15 minutes`, band: earlyBand(lt.early), bands: bandsOf("early"), compare: ["0–2 min", "10–15 min"], outcome: "were still trading a day later", label: (b) => `traded in ${b.replace(" min", "")} of the first 15 minutes` }) : null,
    first24 && lt.devShare !== null ? traitRow({ id: "dev", name: "Developer share", value: lt.devShare === 0 ? "the developer holds nothing" : `the developer holds ${lt.devShare < 0.1 ? "under 0.1" : lt.devShare.toFixed(1)}%`, band: devBand(lt.devShare, lt.hasDeveloper), bands: bandsOf("dev"), outcome: "ever had a real market", label: (b) => `developer held ${b === "Over 5%" ? "over 5%" : b === "0%" ? "nothing" : "up to 5%"}`, clear: devPatternClear(bandsOf("dev")) }) : null,
    lt.momentum !== null && odds.chasing ? traitRow({ id: "momentum", name: "Momentum", value: `at minutes 5–15 its price was ${lt.momentum.toFixed(1)}× its first trade`, band: momentumBand(lt.momentum), bands: odds.chasing.bands as TraitBand[], compare: ["2–5×", "Under 1×"], outcome: "doubled again", label: (b) => MOM[b] ?? b }) : null,
  ].filter((x): x is TraitRow => x !== null) : [];
  const MARK = { better: "✓", worse: "✗", none: "·" } as const;
  const MARK_WORDS = { better: "the better group on Odds", worse: "the worse group on Odds", none: "no clear difference" } as const;

  /* The cohort card does not repeat the status (the Status KPI has it, Matej, 9 December 2026): its big number is the
   * cohort's, or the age at death. */
  const cohortHead = !s.everAlive
    ? (r.cohort
      ? { big: `${(100 - r.cohort.everAlivePct).toFixed(0)}%`, text: `of sampled ${cohortName} never had a real market by the ${defLabel(def)} definition either.` }
      : { big: "–", text: "We don't sample this launchpad yet, so there is no cohort to compare with." })
    : s.alive
      ? (pastCurve ? { big: "", text: beyondSentence ?? "" }
        : dl ? { big: dayOk ? per100({ k: dl.k!, n: dl.n! }) : "–", text: daySentence }
          : { big: "–", text: lp ? `No ${cohortName} curve to compare with yet.` : "We don't sample this launchpad yet, so there is no cohort to compare with." })
      : { big: `Died at ${hrs(s.lifetimeHours)}`, text: `Its last real trade came ${hrs(s.lifetimeHours)} after launch${r.cohort?.atDeath ? `; ${pct(r.cohort.atDeath.share)} of ${cohortName} were still alive at that age` : ""}.` };

  /* Status, its reason, and one sentence from the live numbers only */
  const statusWord: "Alive" | "Dead" | "Never alive" = s.alive ? "Alive" : s.everAlive ? "Dead" : "Never alive";
  return { lp, cohortName, s, v, sym, known, young, hasCohort, utc, day, origin, int, ol, dl, inCurve, pastCurve, dayOk, fromWords, toWords, daySentence, dayInfo, beyondKn, beyondSentence, MIN_AFTER, gradRow, g2, g10, gradSentence, lt, first24, bandsOf, MOM, traitRows, MARK, MARK_WORDS, cohortHead, statusWord };
}

/* the card's text: the page's own sentences (derive), the one the report leads with */
function cardOf(r: Report, d: ReturnType<typeof derive>): TokenCard {
  const { s, sym, known, hasCohort, pastCurve, dl, daySentence, beyondSentence, gradSentence, cohortHead, statusWord, lp, cohortName, day } = d;
  const sentence = r.wasGraduated && gradSentence ? gradSentence
    : hasCohort
      ? (s.alive ? (pastCurve ? beyondSentence ?? "" : dl ? daySentence : cohortHead.text)
        : s.everAlive ? `Died at ${hrs(s.lifetimeHours)}${r.cohort?.atDeath ? `; ${pct(r.cohort.atDeath.share)} of ${cohortName} were still alive at that age` : ""}.`
          : `${cohortHead.big} ${cohortHead.text}`)
      : beyondSentence ?? `$${sym} ${s.alive ? "is alive" : s.everAlive ? "is dead" : "never had a real market"}.`;
  return {
    sym, name: r.name && r.name.replace(/^\$+/, "") !== sym ? r.name : null,
    place: r.wasGraduated ? "pump.fun → PumpSwap" : lp ?? dexName(r.launch.dex),
    age: !known ? `oldest pool ${day(r.launch.oldestAt)}` : r.graduated ? `graduated ${hrs(r.launch.ageHours)} ago` : `${hrs(r.launch.ageHours)} old`,
    status: statusWord, graduated: r.wasGraduated, sentence,
  };
}

export default async function TokenPage({ searchParams }: { searchParams: Promise<{ address?: string; coin?: string }> }) {
  const sp = await searchParams;
  const def = defFrom((await cookies()).get("pulse_def")?.value);
  let address = sp.address?.trim();
  if (!address && sp.coin) {
    address = (await mintFromCoin(sp.coin)) ?? undefined;
    if (!address) return <Search def={def} message="This coin has no Solana token address on CoinGecko." />;
  }
  if (!address) return <Search def={def} />;
  const got = await load(address, def, await clientIp());
  if (!got) return <Search def={def} message="Too many reports from this address in 10 minutes. Try again shortly." />;
  const { r, odds } = got;
  if ("error" in r) return <Search def={def} message={r.error} />;

  const { lp, cohortName, s, v, sym, known, young, hasCohort, utc, day, origin, int, ol, dl, inCurve, pastCurve, dayOk, fromWords, toWords, daySentence, dayInfo, beyondKn, beyondSentence, MIN_AFTER, gradRow, g2, g10, gradSentence, lt, first24, bandsOf, MOM, traitRows, MARK, MARK_WORDS, cohortHead, statusWord } = derive(r, odds, def);
  const why = !known
    ? (s.alive ? "real trading in the last 6 h" : s.everAlive ? `last real trade ${utc(s.lastRealAt)}` : "no 24 h window met the definition")
    : s.byPools ? "its pools traded in the last 24 h" : s.alive ? "real trading in the last 6 h" : s.everAlive ? `last real trade at ${hrs(s.lifetimeHours)}` : "no 24 h window met the definition";
  const hourTrades = v.flow.h1.buys + v.flow.h1.sells;
  const dayTrades = v.flow.h24.buys + v.flow.h24.sells;
  const hl = v.halfLife;
  const hlText = (h: number) => (h < 72 ? `${h.toFixed(h < 10 ? 1 : 0)}h` : `${(h / 24).toFixed(1)}d`);
  const f24 = v.flow.h24;
  /* no trade in 72 h: no "from peak" (a stale last price against old closes says nothing) */
  const pk = v.traded72 ? v.peak : null;
  const verdict = [
    `$${sym} ${s.alive ? "is alive" : s.everAlive ? "is dead" : "never had a real market"}${s.alive && hourTrades > 0 ? `, with ${int(hourTrades)} trades in the last hour` : ""}.`,
    hl.kind === "halving" ? `Its hourly volume halves every ${hlText(hl.hours)} at the pace of the last 72 hours.` : hl.kind === "growing" ? "Its hourly volume rose over the last 72 hours." : "",
    f24.buyers + f24.sellers > 0 ? (f24.buyers >= f24.sellers ? `Buyers outnumber sellers ${int(f24.buyers)} to ${int(f24.sellers)} over 24 h.` : `Sellers outnumber buyers ${int(f24.sellers)} to ${int(f24.buyers)} over 24 h.`) : "No trades in the last 24 h.",
    pk && pk.fromPeak !== null && pk.fromPeak < -0.005 ? `The price is ${Math.round(-pk.fromPeak * 100)}% below its ${pk.source === "ath" ? "all-time high" : pk.source === "launch" ? "peak since launch" : "highest hourly close we can read"} of ${priceText(pk.price)} (${day(pk.at)}).` : "",
  ].filter(Boolean).join(" ");
  const share = `$${sym}: ${statusWord} by the ${defLabel(def)} definition. ${hl.kind === "halving" ? `Hourly volume halves every ${hlText(hl.hours)}. ` : ""}Data by CoinGecko API, via Solana Pulse`;
  const holdersChange = v.holders && v.holders.chart.length > 1 ? { pct: v.holders.chart.at(-1)!.n / v.holders.chart[0].n - 1, days: Math.round((v.holders.chart.at(-1)!.t - v.holders.chart[0].t) / 86_400) } : null;
  const authority = (x: unknown) => (x === "no" || x === null ? "none" : x === "yes" ? "active" : null);
  const mint = authority(v.mint), freeze = authority(v.freeze);
  const DIST = ["var(--acc)", "color-mix(in oklch, var(--acc) 70%, transparent)", "color-mix(in oklch, var(--acc) 45%, transparent)", "color-mix(in oklch, var(--acc) 22%, transparent)"];
  const WINDOW = { m5: "5 min", h1: "1 hour", h6: "6 hours", h24: "24 hours" } as const;
  /* whole dollars from $100 up (the traders table is narrow at 1280 px) */
  const signedUsd = (n: number) => `${n < 0 ? "−" : "+"}${Math.abs(n) >= 100 && Math.abs(n) < 1000 ? `$${Math.round(Math.abs(n))}` : usd(Math.abs(n))}`;

  const faq = [
    { q: "What is the volume half-life?", a: <p>{`We add up the hourly volume of its top pools (${v.hourPools.join(", ")}) and fit a straight line through the logarithm of each of the last 72 complete hours that had trades (the hour still running is left out). If the line slopes down and at least 24 hours had trades, the half-life is how long hourly volume takes to halve at that pace. If it slopes up, the card says “Volume growing”. It describes the last three days, not the future.`}</p> },
    { q: "Where do buys, sells and holders come from?", a: <p>Buys, sells, buyers and sellers per window are CoinGecko&apos;s counts for each of its top pools, added up (a wallet that trades in two pools counts in both). Holders, their trend and the distribution come from CoinGecko Token Info and its holders chart. Top traders are CoinGecko&apos;s top 50 wallets by realized PnL, where CoinGecko has them; &ldquo;fully exited&rdquo; means no balance left.</p> },
    { q: "What is “from peak”?", a: <p>For a coin listed on CoinGecko, the current price against its all-time high. Otherwise against the highest hourly close of its top pool that we can read (up to about 41 days back; from launch for a young token). With no trade in the last 72 hours there is no current price to compare, so the card says so.</p> },
    { q: "How is “still alive a day later” worked out?", a: <p>{`From our daily sample of the same launchpad: of the sampled tokens alive at this token's age (whole hours) that were read long enough after creation to reach a day later, how many were still alive then, as k of n (written “31 in 100” from ${MIN_ALIVE} tokens alive). The curve has a point every hour up to 24 h and every day after that, so for a token under a day old the later age is the next day on the curve, and the sentence names it. One launchpad, so no weights. With fewer than ${MIN_ALIVE} tokens alive at its age, or none observed that long, the report says there are too few.`}</p> },
    { q: "Why is there no cohort for a graduated pump.fun token?", a: <p>When a pump.fun token graduates it moves to a PumpSwap pool. Most new PumpSwap pools in our sample are not graduated pump.fun tokens, so they are no cohort of graduates. We don&apos;t have a reliable cohort for graduated tokens yet.</p> },
    { q: "Why is there no age for some tokens?", a: <p>The age counts from the launch pool. For old tokens that pool is often no longer among the top pools CoinGecko lists, and many old pools carry the date CoinGecko re-indexed them. So when the oldest top pool is not a launchpad&apos;s, the report shows that pool&apos;s date instead of an age. A graduated pump.fun token shows its graduation only when CoinGecko gives the graduation time.</p> },
    { q: "How is this token's own status measured?", a: <p>{`Live, from minute candles of its launch pool${r.pools.length > 1 ? " and its most liquid pool" : ""}, by the same rule as the survival curves. Buyers are not visible in candles, so the buyer condition is not checked here. A token whose own pools show the definition's volume and trades in the last 24 h, still trading at its hourly pace in the last 6 h, is never called dead.`}</p> },
    { q: "Is this a forecast?", a: <p>No. Every number is a record of what happened: this token&apos;s own trades, and what happened to tokens like it in our sample. Not financial advice.</p> },
    { q: "How fresh is the report?", a: <p>{`Read live: ${v.calls} CoinGecko calls for this report (token and pools, Token Info, holders chart, top traders, minute and hourly candles${v.peak?.source === "ath" ? ", the coin's all-time high" : ""}). A response is reused for at most 60 seconds and never after that.`}</p> },
  ].filter((f) => (young ? !/no age for some/.test(f.q) : !/still alive a day later/.test(f.q)) && (r.graduated || !/graduated pump.fun token/.test(f.q)));

  return (
    <div className="content dz tk2">
      {/* a) header */}
      <header className="page-head">
        <div className="tk2-id" style={{ display: "flex", gap: 14, alignItems: "center", minWidth: 0 }}>
          <TokenLogo src={r.image} symbol={sym} size={48} />
          <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
            <div className="tk2-title">
              <h1 className="page-title">${sym}</h1>
              {r.name && r.name.replace(/^\$+/, "") !== sym && <span className="tk2-name">{r.name}</span>}
              {r.priceUsd !== null && <span className="tk2-price">{priceText(r.priceUsd)}</span>}
              {/* no trade in 24 h: no 24 h change (CoinGecko's 0.0% only means no new price) */}
              {v.change24 !== null && dayTrades > 0 ? <span className={`tk2-ch ${v.change24 >= 0 ? "up" : "down"}`}>{`${v.change24 >= 0 ? "+" : "−"}${Math.abs(v.change24).toFixed(1)}% 24h`}</span> : <span className="tk2-ch">– 24h</span>}
            </div>
            <p className="page-sub mono tk2-addr" style={{ fontSize: 12, margin: 0 }}>{r.address}</p>
            {origin && <p className="tk2-origin">{origin.text}<Info text={origin.why} /></p>}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start" }}>
          <a className="btn btn-sol" href={`https://twitter.com/intent/tweet?text=${encodeURIComponent(share)}&url=${encodeURIComponent(`${siteUrl()}/token?address=${r.address}&def=${def}`)}`} target="_blank" rel="noopener">Share on X</a>
          <CopyButton text={r.address} />
        </div>
      </header>

      {/* b) one sentence and three KPIs, one card */}
      <section className="panel tk2-status">
        <p className="tk2-verdict">{verdict}</p>
        <div className="tk2-kpis">
          <div className="kpi">
            <span className="kicker">Status · {defLabel(def)}<Info text={`${defLabel(def)}: ${DEFINITIONS[def].minVolumeUsd.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })} volume and ${DEFINITIONS[def].minTrades} traded minutes in a 24 h window; alive while it still trades at that pace, with a real trade within the last 6 hours.`} /></span>
            <span className={`kpi-value ${s.alive ? "up" : "down"}`}>{statusWord}</span>
            <span className="kpi-sub">{why}</span>
          </div>
          <div className="kpi">
            <span className="kicker">Volume half-life<Info text="A straight line through the logarithm of hourly volume (top pools added up) over the last 72 complete hours that had trades. Shown when the line slopes down and at least 24 hours had trades: the time hourly volume takes to halve at that pace. A record of the last three days, not a forecast." /></span>
            <span className="kpi-value">{hl.kind === "halving" ? hlText(hl.hours) : hl.kind === "growing" ? "Volume growing" : "Too little trading"}</span>
            <span className="kpi-sub">{hl.kind === "halving" ? `hourly volume halves every ${hlText(hl.hours)} at this pace · ${hl.points} of 72 h traded` : hl.kind === "growing" ? `hourly volume rose over the last 72 h, no half-life · ${hl.points} of 72 h traded` : `${hl.points} of the last 72 hours had trades; ${HALF_LIFE_MIN_POINTS} needed`}</span>
          </div>
          <div className="kpi">
            <span className="kicker">From peak</span>
            {!v.traded72 ? (
              <><span className="kpi-value">No recent trades</span><span className="kpi-sub">no trade in the last 72 h</span></>
            ) : pk && pk.fromPeak !== null ? (
              <>
                <span className={`kpi-value ${pk.fromPeak < -0.005 ? "down" : ""}`}>{pk.fromPeak < -0.005 ? `−${Math.round(-pk.fromPeak * 100)}%` : pk.source === "ath" ? "At its peak" : "At its high"}</span>
                <span className="kpi-sub">{pk.fromPeak >= -0.005 && pk.source !== "ath" ? `price now at or above every hourly close since ${day(pk.source === "launch" ? r.launch.createdAt : pk.fromAt)}` : pk.source === "ath" ? `all-time high ${priceText(pk.price)} on ${day(pk.at)} (CoinGecko)` : pk.source === "launch" ? `peak ${priceText(pk.price)} on ${day(pk.at)}, hourly close since launch` : `highest hourly close ${priceText(pk.price)} on ${day(pk.at)}, since ${day(pk.fromAt)}`}</span>
              </>
            ) : (
              <><span className="kpi-value">–</span><span className="kpi-sub">no price history to compare with</span></>
            )}
          </div>
        </div>
      </section>

      {/* c) launch cohort; for a live token on its curve "Will it survive another day?" (13 December 2026) */}
      {hasCohort && (
        <section className="panel panel-pad tk2-cohort">
          {s.alive && <h2 className="section-title tk2-q">Will it survive another day?</h2>}
          <div className="tk2-cohort-head">
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>{lp ? <LaunchpadLabel id={r.launch.launchpadId!} size={16} /> : <b>{dexName(r.launch.dex)}</b>}<span className="kpi-sub">{`$${sym} · ${hrs(r.launch.ageHours)} old · launched ${utc(r.launch.createdAt)}`}</span></span>
            <span className="kicker">Launch cohort · {defLabel(def)}</span>
          </div>
          {pastCurve ? <p className="section-note" style={{ margin: 0, fontSize: 15 }}>{cohortHead.text}</p> : <>
          <div className="tk2-cohort-body">
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span className="tk2-big">{cohortHead.big}</span>
              <p className="section-note" style={{ margin: 0, fontSize: 15 }}>{cohortHead.text}{inCurve && dayInfo ? <Info text={dayInfo} /> : null}</p>
            </div>
            <div className="tk2-peak">
              <span className="kicker">Peak since minutes 5–15<Info text="Highest price that held for two traded minutes, against the volume-weighted price of minutes 5–15 (the Odds rule)." /></span>
              <span className="tk2-peak-v">{r.multiple ? `${r.multiple.toFixed(1)}×` : "–"}</span>
              <span className="kpi-sub">{r.multiple ? "highest held price vs the price in minutes 5–15" : s.complete ? "no trade in minutes 5–15" : "history too long to read here"}</span>
            </div>
          </div>
          {ol?.kind === "ok" && (
            <MiniCurve label="Share of the cohort still alive after the token's current age" height={190} xMax={ol.to - ol.from}
              points={[{ x: 0, y: 1, tip: `At ${gridLabel(ol.from)}: ${ol.aliveAtA.toLocaleString("en-US")} tokens alive` }, ...ol.forward.map((p) => ({ x: p.after, y: p.share, tip: `${later(p.after)} later (at ${gridLabel(p.hours)}): ${pct(p.share)} still alive · ${countsText(p)}` }))]}
              dots={[{ x: 0, label: `you are here · ${gridLabel(ol.from)}` }]}
              /* round labels (13 December 2026, Matej): now, +6h, +12h, +1d, +2d …, not the grid's +38h or +2.6d */
              xTicks={[{ x: 0, label: "now" }, ...[...(ol.to - ol.from < 12 ? [1, 3] : []), 6, 12, 24, 48, 72, 96, 120, 144, 168].filter((h) => h <= ol.to - ol.from).map((h) => ({ x: h, label: `+${h < 24 ? `${h}h` : `${h / 24}d`}` }))]} />
          )}
          {ol?.kind !== "ok" && r.cohort && r.cohort.points.filter((p) => p.hours >= 1).length >= 2 && (
            <SurvivalChart curves={[{ launchpad: r.launch.launchpadId ?? "all", pools: r.cohort.pools, everAlivePct: r.cohort.everAlivePct, points: r.cohort.points }]} height={220}
              marker={{ hours: Math.max(1, s.alive ? r.launch.ageHours : s.everAlive ? s.lifetimeHours : 1), label: `$${sym} · ${s.alive ? `you are here · ${hrs(r.launch.ageHours)}` : s.everAlive ? `died ${hrs(s.lifetimeHours)}` : "never alive"}` }} />
          )}
          {inCurve && (
            <div className="tk2-traits">
              <h3 className="tk2-traits-head">How tokens like this one did<Info text={`This token's launch traits, placed in the groups Odds measured on pump.fun tokens (${defLabel(def)} definition). ✓: its group did better than the other end by the Odds rule; ✗: worse; ·: no clear difference, or a group Odds does not compare. Read from this report's own Token Info and minute candles, no extra call.${first24 ? "" : " GT Score and developer share are left out after a token's first 24 h: Odds measured them near launch, and both change later."}`} /></h3>
              {r.launch.launchpadId !== "pump-fun" ? <p className="kpi-sub" style={{ margin: 0 }}>{`The traits on Odds are measured on pump.fun tokens only, so there is nothing to compare a ${lp ?? "token of this launchpad"} token with yet.`}</p>
                : traitRows.length ? (
                  <ul className="tk2-trait-list">
                    {traitRows.map((t) => (
                      <li key={t.id} className="tk2-trait" data-mark={t.mark}>
                        <span className="tk2-mark" role="img" aria-label={MARK_WORDS[t.mark]}>{MARK[t.mark]}</span>
                        <span className="tk2-trait-text">
                          <span><b>{t.name}</b>{`: ${t.value}`}</span>
                          <span className="tk2-trait-share">{`${cap1(t.band)}: ${t.share} ${t.outcome}${t.other ? ` · ${t.other.band}: ${t.other.share}` : ""}`}{t.note ? <Info text={`· because: ${t.note}.`} /> : null}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="kpi-sub" style={{ margin: 0 }}>None of its launch traits can be read here yet.</p>}
              <span className="src">What happened to similar tokens in our sample. Not a forecast.</span>
            </div>
          )}
          </>}
          {r.cohort && <span className="src">{`${cohortName} · ${defLabel(def)} · sample n=${int(r.cohort.pools)}${r.sampleDays ? ` · launched ${r.sampleDays.first.slice(0, 10)} to ${r.sampleDays.last.slice(0, 10)}` : ""}${r.cohort.observedHours ? ` · ${observedFor(r.cohort.observedHours)}` : ""}`}</span>}
        </section>
      )}

      {gradSentence && (
        <section className="panel panel-pad tk2-beyond tk2-grad"><p className="section-note" style={{ margin: 0, fontSize: 15, display: "inline-flex", alignItems: "center", flexWrap: "wrap" }}>{gradSentence}<Info text={`Graduates only, from the “after graduation” rows on Odds: the highest price that held two traded minutes after graduation, against the first price on the new pool (PumpSwap). k of n: graduates that reached that multiple; a row needs ${MIN_AFTER} graduates. About graduates in our sample, not this token.`} /></p></section>
      )}
      {!hasCohort && beyondSentence && (
        <section className="panel panel-pad tk2-beyond"><p className="section-note" style={{ margin: 0, fontSize: 15 }}>{beyondSentence}</p></section>
      )}

      {/* d) price and volume, full width */}
      <section className="panel panel-pad tk2-panel">
        <PriceVolume week={v.week} month={v.month} pool={v.topPool} fitFrom={hl.from} fitTo={hl.to} sym={sym}
          info={`Price: the top pool (${v.hourPools[0] ?? "none"}), close per candle. Volume: 7D adds up the top pools (${v.hourPools.join(", ") || "none"}) per hour; 30D (4 h) and ALL (daily) are the top pool only. ALL is read when you pick it.`} />
      </section>

      {/* e) four cards of equal height */}
      <div className="tk2-row4">
        <section className="panel panel-pad tk2-panel">
          <b style={{ display: "inline-flex", alignItems: "center" }}>Buy / sell pressure<Info text="CoinGecko's buys, sells, buyers and sellers for each of the token's top pools, added up (a wallet that trades in two pools counts in both)." /></b>
          {FLOW_WINDOWS.map((w) => {
            const x = v.flow[w], all = x.buys + x.sells;
            return (
              <div key={w} className="tk2-flow">
                <div className="tk2-flow-top"><span className="kicker">{WINDOW[w]}</span><span className="kpi-sub">{`${int(x.buyers)} buyers · ${int(x.sellers)} sellers`}</span></div>
                <div className="tk2-flow-bar" role="img" aria-label={`${WINDOW[w]}: ${int(x.buys)} buys, ${int(x.sells)} sells`}>
                  {all > 0 ? <><span style={{ flex: x.buys, background: "var(--up)" }} /><span style={{ flex: x.sells, background: "var(--down)" }} /></> : <span style={{ flex: 1, background: "var(--chip)" }} />}
                </div>
                <div className="tk2-flow-top mono"><span>{`${int(x.buys)} buys`}</span><span>{`${int(x.sells)} sells`}</span></div>
              </div>
            );
          })}
        </section>
        <section className="panel panel-pad tk2-panel">
          <b style={{ display: "inline-flex", alignItems: "center" }}>Holders<Info text="Holder count and the share of supply held by the largest wallets (top 10, 11–20, 21–40, the rest): CoinGecko Token Info. The trend: CoinGecko's holders chart, one point a day." /></b>
          {v.holders ? (
            <>
              <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
                <span className="tk2-num">{int(v.holders.count)}</span>
                {holdersChange && <span className={`kpi-sub ${holdersChange.pct >= 0 ? "up" : "down"}`}>{`${holdersChange.pct >= 0 ? "+" : "−"}${Math.abs(holdersChange.pct * 100).toFixed(1)}% in ${holdersChange.days} d`}</span>}
              </div>
              {v.holders.chart.length > 1 && <HoldersLine points={v.holders.chart} label={`$${sym} holders per day`} />}
              {v.holders.dist.length > 0 && (
                <>
                  <div className="tk2-dist" role="img" aria-label={v.holders.dist.map((d) => `${d.label} ${d.pct.toFixed(1)}%`).join(", ")}>
                    {v.holders.dist.map((d, k) => <span key={d.label} title={`${d.label}: ${d.pct.toFixed(1)}% of supply`} style={{ flex: Math.max(d.pct, 0.5), background: DIST[k] }} />)}
                  </div>
                  <div className="tk2-legend">{v.holders.dist.map((d, k) => <span key={d.label}><i style={{ background: DIST[k] }} />{`${d.label} ${d.pct.toFixed(1)}%`}</span>)}</div>
                </>
              )}
            </>
          ) : <Empty text="No holder data for this token yet." />}
          {(mint === "active" || freeze === "active") && (
            <div className="tk2-chips">
              {mint === "active" && <span className="tk2-warn">Mint authority active<Info text="Someone can still mint new tokens, so the supply can grow (CoinGecko Token Info)." /></span>}
              {freeze === "active" && <span className="tk2-warn">Freeze authority active<Info text="Someone can still freeze holders' token accounts, so they could not sell (CoinGecko Token Info)." /></span>}
            </div>
          )}
        </section>
        <section className="panel panel-pad tk2-panel">
          <b>Liquidity</b>
          <div className="tk2-stat"><span className="kicker">Total, all pools</span><span className="tk2-num">{usd(v.liquidity)}</span></div>
          {r.fdvUsd ? <div className="tk2-stat"><span className="kicker">Liquidity / FDV</span><span className="tk2-num">{`${((v.liquidity / r.fdvUsd) * 100).toFixed(2)}%`}</span><span className="kpi-sub">{`FDV ${usd(r.fdvUsd)}`}</span></div> : <span className="kpi-sub">no FDV from CoinGecko</span>}
        </section>
        <section className="panel panel-pad tk2-panel">
          <b style={{ display: "inline-flex", alignItems: "center" }}>{v.traders ? `Top ${v.traders.n} trader${v.traders.n === 1 ? "" : "s"}` : "Top traders"}<Info text={v.traders ? "CoinGecko's top wallets by realized PnL. In profit: realized plus unrealized PnL above zero. Fully exited: no balance left. Holds: balance as a share of the tokens it bought." : "CoinGecko returns no top traders for this token."} /></b>
          {v.traders ? (
            <>
              <div style={{ display: "flex", gap: 22, flexWrap: "wrap" }}>
                <div className="tk2-stat"><span className="kicker">In profit</span><span className="tk2-num">{`${v.traders.inProfit} / ${v.traders.n}`}</span></div>
                <div className="tk2-stat"><span className="kicker">Fully exited</span><span className="tk2-num">{`${v.traders.exited} / ${v.traders.n}`}</span></div>
              </div>
              <table className="table tk2-traders">
                <thead><tr><th>Wallet</th><th>PnL</th><th>Holds</th></tr></thead>
                <tbody>{v.traders.rows.map((w) => (<tr key={w.address} style={{ cursor: "default" }}><td className="mono">{`${w.address.slice(0, 4)}…${w.address.slice(-4)}`}</td><td>{signedUsd(w.pnl)}</td><td>{w.holds === null ? "–" : `${Math.round(w.holds * 100)}%`}</td></tr>))}</tbody>
              </table>
            </>
          ) : <Empty text="Not available for this token" />}
        </section>
      </div>

      {/* f) pools */}
      <section className="panel panel-pad" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div className="section-head"><h2 className="section-title" style={{ display: "inline-flex", alignItems: "center" }}>Pools<Info text="The token's top pools on Solana where it is the base token, read live from CoinGecko. Each row opens the pool on GeckoTerminal." /></h2></div>
          <div className="tbl-scroll"><table className="table tk2-pools" style={{ fontSize: 12.5 }}>
            <thead><tr><th>Pool</th><th>DEX</th><th>Liquidity</th><th>24h volume</th><th>24h trades</th></tr></thead>
            <tbody>{r.pools.map((p) => (<tr key={p.address}><td><a className="tk2-pool-link" href={`https://www.geckoterminal.com/solana/pools/${p.address}`} target="_blank" rel="noopener" aria-label={`${p.name} on GeckoTerminal (opens in a new tab)`}><TokenLogo src={r.image} symbol={sym} size={18} />{p.name}<span className="tk2-ext" aria-hidden="true">↗</span></a></td><td style={{ textAlign: "left" }}>{dexName(p.dex)}</td><td>{usd(p.reserve)}</td><td>{usd(p.volume24)}</td><td>{p.tx24.toLocaleString("en-US")}</td></tr>))}</tbody>
          </table></div>
      </section>
      <Faq title="About Token report" items={faq} />
      <footer className="src">{`Data: CoinGecko on-chain API (token, pools, Token Info, holders chart, top traders, minute and hourly OHLCV)${v.peak?.source === "ath" ? " and the coin's all-time high" : ""} · status and cohort by Solana Pulse · read live, ${v.calls} CoinGecko calls · not financial advice.`}</footer>
    </div>
  );
}
