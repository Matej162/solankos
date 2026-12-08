/**
 * The shared-link card (Open Graph, 1200×630; 8 December 2026): dark, the Solana gradient on top, a kicker, a title,
 * up to three numbers and "Solana Pulse". Drawn by next/og from numbers we already have (no API call).
 */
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
          <span style={{ width: 30, height: 30, borderRadius: 15, display: "flex", background: "linear-gradient(135deg, #9945ff, #14f195)" }} />
          Solana Pulse
        </span>
        <span>{foot}</span>
      </div>
    </div>
  );
}
