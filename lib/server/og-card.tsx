/**
 * The shared-link card (Open Graph, 1200×630; 8 December 2026): dark, the Solana gradient on top, a kicker, a title,
 * up to three numbers and "Solankos". Drawn by next/og from numbers we already have (no API call).
 */
/* the logo mark (13 December 2026, Matej: "Survival bars"), the same drawing as app/icon.svg */
const LOGO = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32"><defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="3" y1="29" x2="29" y2="3"><stop offset="0" stop-color="#8b5cf6"/><stop offset="1" stop-color="#22c55e"/></linearGradient></defs><rect x="2" y="2" width="28" height="28" rx="8" fill="url(#g)"/><rect x="7.5" y="8" width="3.4" height="16" rx="1.2" fill="#0b0b0f"/><rect x="12.5" y="14" width="3.4" height="10" rx="1.2" fill="#0b0b0f"/><rect x="17.5" y="19" width="3.4" height="5" rx="1.2" fill="#0b0b0f"/><rect x="22.5" y="21.6" width="3.4" height="2.4" rx="1.2" fill="#0b0b0f"/></svg>').toString("base64")}`;

export type CardNumber = { value: string; label: string };

export function OgCard({ kicker, hero, title, numbers, foot }: { kicker: string; hero?: string; title: string; numbers: CardNumber[]; foot: string }) {
  return (
    <div style={{ width: 1200, height: 630, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "56px 64px", background: "#111114", color: "#f4f4f6", fontFamily: "sans-serif", position: "relative" }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 8, display: "flex", background: "linear-gradient(90deg, #9945ff, #14f195)" }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <span style={{ fontSize: 22, letterSpacing: 3, textTransform: "uppercase", color: "#9a9aa6" }}>{kicker}</span>
        {hero && <span style={{ fontSize: 150, fontWeight: 700, lineHeight: 1, letterSpacing: -6, color: "#c7a8ff", marginTop: 10 }}>{hero}</span>}
        <span style={{ fontSize: numbers.length ? 54 : 64, fontWeight: 700, lineHeight: 1.12, letterSpacing: -1.5, maxWidth: 1060 }}>{title}</span>
      </div>
      {numbers.length > 0 && (
        <div style={{ display: "flex", gap: 28 }}>
          {numbers.map((n) => (
            <div key={n.label} style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, padding: "22px 26px", borderRadius: 18, border: "1px solid #2c2c34", background: "#18181d" }}>
              <span style={{ fontSize: 60, fontWeight: 700, letterSpacing: -2, color: "#c7a8ff" }}>{n.value}</span>
              <span style={{ fontSize: 22, lineHeight: 1.3, color: "#b4b4be" }}>{n.label}</span>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 22, color: "#8a8a96" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 14, color: "#f4f4f6", fontSize: 30, fontWeight: 700 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- next/og draws plain img */}
          <img src={LOGO} width={40} height={40} alt="" />
          Solankos
          <span style={{ fontSize: 22, fontWeight: 400, color: "#8a8a96", marginLeft: 4 }}>memecoin survival, measured</span>
        </span>
        <span>{foot}</span>
      </div>
    </div>
  );
}

/* the Token report's card (13 December 2026, Matej): the same frame, the token and its status, the report's sentence */
const STATUS_COLOR = { Alive: "#4cd47a", Dead: "#ff7b72", "Never had a real market": "#ff7b72", "No real market yet": "#b9b4c8" } as const;
const pill = (color: string) => ({ display: "flex", alignItems: "center", padding: "8px 20px", borderRadius: 999, fontSize: 28, fontWeight: 700, color, border: `2px solid ${color}`, background: "#18181d" });

export function OgToken({ sym, name, place, age, status, graduated, sentence }: { sym: string; name: string | null; place: string; age: string; status: keyof typeof STATUS_COLOR; graduated: boolean; sentence: string }) {
  const long = sentence.length > 120;
  return (
    <div style={{ width: 1200, height: 630, display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "56px 64px", background: "#111114", color: "#f4f4f6", fontFamily: "sans-serif", position: "relative" }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 8, display: "flex", background: "linear-gradient(90deg, #9945ff, #14f195)" }} />
      <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
        <span style={{ fontSize: 22, letterSpacing: 3, textTransform: "uppercase", color: "#9a9aa6" }}>{`Token report · ${place} · ${age}`}</span>
        <div style={{ display: "flex", alignItems: "center", gap: 22, flexWrap: "wrap" }}>
          <span style={{ fontSize: sym.length > 12 ? 64 : 84, fontWeight: 700, letterSpacing: -2, lineHeight: 1 }}>{`$${sym}`}</span>
          {name && <span style={{ fontSize: 34, color: "#9a9aa6", maxWidth: 520, overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{name}</span>}
          <span style={pill(STATUS_COLOR[status])}>{status}</span>
          {graduated && <span style={pill("#c7a8ff")}>Graduated</span>}
        </div>
        <span style={{ fontSize: long ? 38 : 46, fontWeight: 600, lineHeight: 1.25, letterSpacing: -0.5, maxWidth: 1072, color: "#e6e6ea" }}>{sentence}</span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 22, color: "#8a8a96" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 14, color: "#f4f4f6", fontSize: 30, fontWeight: 700 }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- next/og draws plain img */}
          <img src={LOGO} width={40} height={40} alt="" />
          Solankos
          <span style={{ fontSize: 22, fontWeight: 400, color: "#8a8a96", marginLeft: 4 }}>memecoin survival, measured</span>
        </span>
        <span>Data by CoinGecko API</span>
      </div>
    </div>
  );
}
