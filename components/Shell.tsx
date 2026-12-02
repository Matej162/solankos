"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { applyTheme, storage } from "@/lib/client-prefs";
import { IconGrid, IconMenu, IconMethod, IconNews, IconPanel, IconReport, IconSearch, IconSettings } from "./Icons";
import { Tooltip } from "./Tooltip";

const DASHBOARDS: Array<[string, string]> = [
  ["/", "Overview"], ["/highlights", "Highlights"], ["/survival", "Survival"], ["/odds", "Odds"], ["/launchpads", "Launchpads"], ["/etf", "SOL ETF"],
];
const TOP: Array<{ href: string; label: string; icon: React.ReactNode }> = [
  { href: "/token", label: "Token report", icon: <IconSearch /> },
  { href: "/news", label: "News", icon: <IconNews /> },
  { href: "/weekly", label: "Weekly report", icon: <IconReport /> },
  { href: "/method", label: "Method", icon: <IconMethod /> },
];


/** The workspace frame: collapsible sidebar (state remembered), settings menu with the theme, first-visit note. */
export function Shell({ children, theme: initialTheme }: { children: React.ReactNode; theme: "dark" | "light" }) {
  const path = usePathname();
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

  const intro = !introSeen || introAgain;
  const toggle = () => storage.set("pulse_sidebar", collapsed ? "open" : "collapsed");
  const chooseTheme = (t: "dark" | "light") => { setTheme(t); applyTheme(t); };
  const closeIntro = () => { setIntroAgain(false); storage.set("pulse_intro_seen", "1"); };
  const inDash = DASHBOARDS.some(([href]) => href === path);
  const label = (text: string, node: React.ReactNode) => (collapsed ? <Tooltip text={text}>{node}</Tooltip> : node);

  return (
    <div className="shell">
      <div className="scrim" data-open={open} onClick={() => setOpen(false)} />
      <aside className="sidebar" data-collapsed={collapsed} data-open={open} aria-label="Navigation">
        <div className="sidebar-head">
          <Link href="/" className="brand"><span className="brand-mark" /><span className="brand-text">solana pulse</span></Link>
          <button className="icon-btn" onClick={toggle} aria-label={collapsed ? "Open sidebar" : "Close sidebar"} title={collapsed ? "Open sidebar" : "Close sidebar"}><IconPanel /></button>
        </div>
        {label("Dashboards", <Link href="/" className="nav-item" data-active={inDash}><IconGrid /><span className="nav-label">Dashboards</span></Link>)}
        <div className="nav-subs">
          {DASHBOARDS.map(([href, text]) => (<Link key={href} href={href} className="nav-sub" data-active={href === path}>{text}</Link>))}
        </div>
        {TOP.map((item) => (
          <div key={item.href}>{label(item.label, <Link href={item.href} className="nav-item" data-active={path.startsWith(item.href)}>{item.icon}<span className="nav-label">{item.label}</span></Link>)}</div>
        ))}
        <div className="sidebar-foot">
          {label("Settings", <button className="nav-item" style={{ border: 0, background: "none", width: "100%" }} onClick={() => setMenu(!menu)} aria-expanded={menu}><IconSettings /><span className="nav-label">Settings</span></button>)}
          {menu && (
            <div className="menu" role="menu">
              <span className="menu-label">Theme</span>
              <div className="seg">
                {(["dark", "light"] as const).map((t) => (<button key={t} data-on={theme === t} onClick={() => chooseTheme(t)}>{t === "dark" ? "Dark" : "Light"}</button>))}
              </div>
              <button className="menu-link" onClick={() => { setIntroAgain(true); setMenu(false); }}>What is Solana Pulse?</button>
            </div>
          )}
          <div className="sidebar-foot-text">Data by CoinGecko API · SoSoValue<br />Visual style after Coinlee</div>
        </div>
      </aside>
      <div className="main">
        <div className="mobile-bar">
          <button className="icon-btn" onClick={() => setOpen(true)} aria-label="Menu"><IconMenu /></button>
          <span className="brand"><span className="brand-mark" /><span className="brand-text">solana pulse</span></span>
        </div>
        {children}
      </div>
      {intro && (
        <div className="modal-wrap" role="dialog" aria-modal="true" aria-labelledby="intro-title" onClick={closeIntro}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2 id="intro-title">What is Solana Pulse</h2>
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
