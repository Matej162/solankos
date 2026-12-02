import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/** Lint for the web app (app/, components/, lib/). The daily jobs in scripts/ are checked by tsc in `npm run check`. */
const config = [
  ...nextVitals,
  ...nextTs,
  { ignores: [".next/**", ".next-check/**", "scripts/**", "design/**", "data/**", "out/**", "node_modules/**", "next-env.d.ts"] },
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      /* Token logos come from many hosts (CoinGecko, IPFS gateways, launchpads); next/image would need each allow-listed. */
      "@next/next/no-img-element": "off",
    },
  },
];
export default config;
