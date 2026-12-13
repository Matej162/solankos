import type { MetadataRoute } from "next";

/** The web app manifest (13 December 2026): name, colours and the "Survival bars" icons. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Solankos · memecoin survival, measured",
    short_name: "Solankos",
    description: "How long new Solana tokens survive, by launchpad. Data by CoinGecko API.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0b0f",
    theme_color: "#0b0b0f",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
