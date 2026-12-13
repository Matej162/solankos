import { redirect } from "next/navigation";

/* 13 December 2026 (Matej): SOL ETF is out of the story. The page goes to the Overview; the old page is in git history
 * (commit ed71107), its parts (components/EtfParts.tsx) and the daily ETF step (scripts/pulse/etf.ts) stay. */
export default function EtfPage() {
  redirect("/");
}
