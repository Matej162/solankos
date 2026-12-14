import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The Token report's shared-link card (13 December 2026) carries its own text in the image URL, so drawing it needs no
 * CoinGecko call. The text is signed, so nobody can make a card on this site say something the report did not.
 * The key is a server secret that never leaves the server (Vercel's CRON_SECRET, else the database URL).
 */
export type TokenCard = { sym: string; name: string | null; place: string; age: string; status: "Alive" | "Dead" | "Never had a real market" | "No real market yet"; graduated: boolean; sentence: string };

const secret = () => process.env.CRON_SECRET || process.env.PULSE_DATABASE_URL || "local-dev";
const mac = (d: string) => createHmac("sha256", secret()).update(d).digest("base64url").slice(0, 22);

export function signCard(card: TokenCard) {
  const d = Buffer.from(JSON.stringify(card)).toString("base64url");
  return `d=${d}&s=${mac(d)}`;
}

export function readCard(d: string | null, s: string | null): TokenCard | null {
  if (!d || !s) return null;
  const a = Buffer.from(mac(d)), b = Buffer.from(s);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try { return JSON.parse(Buffer.from(d, "base64url").toString("utf8")) as TokenCard; } catch { return null; }
}
