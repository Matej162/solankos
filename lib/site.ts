/** The site's public address (14 December 2026, Matej): PULSE_SITE_URL when set, else https://solankos.vercel.app.
 * Shared links, the link cards (metadataBase), "Share on X", the Weekly X thread and embed snippets all use it, so no
 * other deployment address (solana-pulse-five.vercel.app) reaches a shared link. Server only (it reads the environment). */
export const SITE_DEFAULT = "https://solankos.vercel.app";
export const siteUrl = () => (process.env.PULSE_SITE_URL?.trim() || SITE_DEFAULT).replace(/\/$/, "");
