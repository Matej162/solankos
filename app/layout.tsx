import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { cookies } from "next/headers";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  /* absolute URLs for the shared-link cards (PULSE_SITE_URL, as in "Share on X") */
  metadataBase: new URL((process.env.PULSE_SITE_URL || "https://solana-pulse-five.vercel.app").replace(/\/$/, "")),
  applicationName: "Solankos",
  openGraph: { siteName: "Solankos", type: "website" },
  title: { default: "Solankos · memecoin survival, measured", template: "%s · Solankos" },
  description: "Solankos, memecoin survival, measured: how long new Solana tokens survive, by launchpad, with the Solana market around them. Data by CoinGecko API.",
};

/** The theme comes from a cookie so the server renders the right colours (no flash). Dark by default. */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get("pulse_theme")?.value === "light" ? "light" : "dark";
  return (
    <html lang="en" data-theme={theme} className={`${geist.variable} ${geistMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
