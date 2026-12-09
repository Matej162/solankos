"use client";
import { useState } from "react";

/**
 * A coin's or token's logo at a fixed size, loaded lazily. The image comes from responses we already have (CoinGecko
 * coins/markets "image", on-chain Token Info "image_url", stored at capture for sampled tokens); with none, CoinGecko's
 * "missing.png", or an image that fails to load, a circle with the symbol's first letter (5 December 2026).
 */
export function TokenLogo({ src, symbol, size = 22 }: { src?: string | null; symbol: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const letter = (symbol.replace(/^\$/, "").trim()[0] ?? "?").toUpperCase();
  if (!src || src.includes("missing") || failed) {
    /* a stable hue per symbol, so the same token keeps its colour */
    const hue = [...symbol].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
    return (
      <span aria-hidden className="tk-logo" style={{ flex: `0 0 ${size}px`, width: size, height: size, borderRadius: "50%", display: "inline-grid", placeItems: "center", background: `oklch(0.72 0.12 ${hue})`, color: "oklch(0.18 0.01 285)", font: `700 ${Math.round(size * 0.45)}px/1 var(--font-geist), sans-serif` }}>{letter}</span>
    );
  }
  return <img className="tk-logo" src={src} alt="" width={size} height={size} loading="lazy" decoding="async" onError={() => setFailed(true)} style={{ flex: `0 0 ${size}px`, width: size, height: size, borderRadius: "50%", objectFit: "cover", background: "var(--chip)" }} />;
}
