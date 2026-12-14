"use client";
import { Tooltip } from "./Tooltip";
import { LogoMark } from "./LogoMark";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { applyTheme, setCookie, storage } from "@/lib/client-prefs";
import { IconCalendar, IconChart, IconClose, IconCurve, IconDice, IconGrid, IconMenu, IconNews, IconPanel, IconRocket, IconSearch, IconSettings, IconSpark } from "./Icons";

type Item = { href: string; label: string; icon: React.ReactNode };
/* Every page has its own icon (3 December 2026). Order (14 December 2026, Matej): Overview, Token report, the launch
 * pages, Market and Highlights, a divider, then News and the Weekly report; Method and "What is Solankos?" stay below. */
const DASHBOARDS: Item[] = [
  { href: "/", label: "Overview", icon: <IconGrid /> },
  { href: "/token", label: "Token report", icon: <IconSearch /> },
  { href: "/survival", label: "Survival", icon: <IconCurve /> },
  { href: "/odds", label: "Odds", icon: <IconDice /> },
  { href: "/launchpads", label: "Launchpads", icon: <IconRocket /> },
  { href: "/market", label: "Market", icon: <IconChart /> },
  { href: "/highlights", label: "Highlights", icon: <IconSpark /> },
];
const TOOLS: Item[] = [
  { href: "/news", label: "News", icon: <IconNews /> },
  { href: "/weekly", label: "Weekly report", icon: <IconCalendar /> },
];
const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

/** A sidebar entry: icon, label, and (collapsed sidebar only, CSS) a pill tooltip to the right with no delay. */
function NavLink({ item, path }: { item: Item; path: string }) {
  const active = isActive(path, item.href);
  return (
    <Link href={item.href} className="nav-item" data-active={active} aria-current={active ? "page" : undefined} aria-label={item.label}>
      <span className="nav-icon">{item.icon}</span>
      <span className="nav-label">{item.label}</span>
      <span className="side-tip" aria-hidden>{item.label}</span>
    </Link>
  );
}


export type Def = "strict" | "default";
/* The two survival definitions, as on the Method page */
/* shown in a tooltip over each button (9 December 2026), no longer as a note under the switch */
const DEF_TEXT: Record<Def, string> = {
  strict: "Strict: a token counts as alive while it has at least $5,000 of volume and 25 traded minutes in the past 24 h. The higher bar: only a sizeable market counts.",
  default: "Loose: a token counts as alive while it has at least $500 of volume and 10 traded minutes in the past 24 h. The lower bar: small markets count too.",
};

/**
 * Definition and theme, the only place they are chosen (4 December 2026): every page reads the definition from the
 * pulse_def cookie, so a choice refreshes the server render. Open sidebar: always visible at the foot; collapsed: in
 * the settings menu.
 */
function Settings({ def, theme, onDef, onTheme }: { def: Def; theme: "dark" | "light"; onDef: (d: Def) => void; onTheme: (t: "dark" | "light") => void }) {
  return (
    <>
      <span className="menu-label">Survival definition</span>
      <div className="seg seg-full" role="radiogroup" aria-label="Survival definition">
        {(["strict", "default"] as const).map((d) => (<Tooltip key={d} className="seg-tip" text={DEF_TEXT[d]}><button role="radio" aria-checked={def === d} data-on={def === d} aria-label={DEF_TEXT[d]} onClick={() => onDef(d)}>{d === "strict" ? "Strict" : "Loose"}</button></Tooltip>))}
      </div>
      <span className="menu-label">Theme</span>
      <div className="seg seg-full" role="radiogroup" aria-label="Theme">
        {(["dark", "light"] as const).map((t) => (<button key={t} role="radio" aria-checked={theme === t} data-on={theme === t} onClick={() => onTheme(t)}>{t === "dark" ? "Dark" : "Light"}</button>))}
      </div>
    </>
  );
}

/** The workspace frame: collapsible sidebar (state remembered), definition and theme, first-visit note. */
export function Shell({ children, theme: initialTheme, def }: { children: React.ReactNode; theme: "dark" | "light"; def: Def }) {
  const path = usePathname();
  const router = useRouter();
  /* Remembered in localStorage; the server renders the defaults (open sidebar, no intro) and the browser corrects. */
  const collapsed = useSyncExternalStore(storage.subscribe, () => storage.get("pulse_sidebar") === "collapsed", () => false);
  const introSeen = useSyncExternalStore(storage.subscribe, () => storage.get("pulse_intro_seen") === "1" || new URLSearchParams(window.location.search).has("nointro"), () => true);
  const [introAgain, setIntroAgain] = useState(false);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [theme, setTheme] = useState(initialTheme);
  /* Close the mobile drawer and the menu when the page changes (adjusting state during render, not in an effect). */
  const [seenPath, setSeenPath] = useState(path);
  if (seenPath !== path) { setSeenPath(path); setOpen(false); setMenu(false); }

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setMenu(false); setOpen(false); } };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);
  /* the phone drawer (9 December 2026): the page under it does not scroll while it is open */
  useEffect(() => {
    if (!open) return;
    const html = document.documentElement, prev = html.style.overflow;
    html.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    return () => { html.style.overflow = prev; document.body.style.overflow = ""; };
  }, [open]);

  const intro = !introSeen || introAgain;
  const toggle = () => storage.set("pulse_sidebar", collapsed ? "open" : "collapsed");
  const chooseTheme = (t: "dark" | "light") => { setTheme(t); applyTheme(t); };
  /* a shared link's ?def= (proxy.ts) leaves the address: drop it, or it would set the old choice again */
  const chooseDef = (d: Def) => {
    setCookie("pulse_def", d);
    const u = new URL(window.location.href);
    if (u.searchParams.has("def")) { u.searchParams.delete("def"); window.history.replaceState(null, "", u.pathname + u.search + u.hash); }
    router.refresh();
  };
  const closeIntro = () => { setIntroAgain(false); storage.set("pulse_intro_seen", "1"); };
  return (
    <div className="shell">
      <div className="scrim" data-open={open} onClick={() => setOpen(false)} />
      <aside className="sidebar" data-collapsed={collapsed} data-open={open} aria-label="Navigation">
        {/* Open: logo and wordmark, with "Hide sidebar" at the right. Collapsed: only the logo, which turns into the panel
            icon on hover with "Show sidebar"; a click opens. Which one shows is CSS, so the server render matches. */}
        <div className="sidebar-head">
          <Link href="/" className="brand head-open"><LogoMark /><span className="brand-text">Solankos</span></Link>
          <button className="side-btn head-open hide-btn" onClick={toggle} aria-label="Hide sidebar"><IconPanel /><span className="side-tip" aria-hidden>Hide sidebar</span></button>
          {/* phone drawer only (CSS): close */}
          <button className="side-btn close-btn" onClick={() => setOpen(false)} aria-label="Close menu"><IconClose size={18} /></button>
          <button className="logo-toggle head-collapsed" onClick={toggle} aria-label="Show sidebar">
            <LogoMark /><span className="logo-panel"><IconPanel /></span>
            <span className="side-tip" aria-hidden>Show sidebar</span>
          </button>
        </div>
        {/* a tap on a link closes the drawer, also on the page already open */}
        <nav className="nav" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}>
          <span className="nav-section">Dashboards</span>
          {DASHBOARDS.map((item) => <NavLink key={item.href} item={item} path={path} />)}
          <div className="nav-divider" role="separator" />
          {TOOLS.map((item) => <NavLink key={item.href} item={item} path={path} />)}
        </nav>
        <div className="sidebar-foot">
          {/* open sidebar: the settings stand at the foot; collapsed: behind the gear (CSS decides, so the server render matches) */}
          <div className="settings-block">
            <Settings def={def} theme={theme} onDef={chooseDef} onTheme={chooseTheme} />
            <div className="foot-links"><Link href="/method" aria-current={path === "/method" ? "page" : undefined} onClick={() => setOpen(false)}>Method</Link><button onClick={() => { setIntroAgain(true); setOpen(false); }}>What is Solankos?</button></div>
          </div>
          <button className="nav-item settings-gear" onClick={() => setMenu(!menu)} aria-expanded={menu} aria-label="Settings"><span className="nav-icon"><IconSettings /></span><span className="nav-label">Settings</span><span className="side-tip" aria-hidden>Settings</span></button>
          {menu && (
            <div className="menu" role="menu">
              <Settings def={def} theme={theme} onDef={chooseDef} onTheme={chooseTheme} />
              <div className="foot-links"><Link href="/method" onClick={() => setMenu(false)}>Method</Link><button onClick={() => { setIntroAgain(true); setMenu(false); }}>What is Solankos?</button></div>
            </div>
          )}
          <a className="sidebar-foot-text powered" href="https://www.coingecko.com" target="_blank" rel="noopener noreferrer">Powered by CoinGecko</a>
        </div>
      </aside>
      <div className="main">
        <div className="mobile-bar">
          <button className="icon-btn" onClick={() => setOpen(true)} aria-label="Menu"><IconMenu /></button>
          <span className="brand"><LogoMark /><span className="brand-text">Solankos</span></span>
        </div>
        {children}
      </div>
      {intro && (
        <div className="modal-wrap" role="dialog" aria-modal="true" aria-labelledby="intro-title" onClick={closeIntro}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2 id="intro-title">What is Solankos</h2>
            <p>We follow a random sample of new Solana tokens from every launchpad, every day, and measure how long each one keeps a real market.</p>
            <p>The survival curves, odds and launchpad comparisons come from that sample; the market around it from CoinGecko.</p>
            <p>Every number shows its sample size. How we measure is on the Method page.</p>
            <div style={{ display: "flex", justifyContent: "flex-end" }}><button className="btn btn-sol" onClick={closeIntro} autoFocus>Got it</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
