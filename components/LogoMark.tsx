import { useId } from "react";

/** The Solana Pulse mark (13 December 2026, Matej: "Pulse tile" from design/Solana Pulse Logos): a dark pulse cut
 * into a purple-to-green tile. The same drawing as app/icon.svg; the gradient id is per instance, as the sidebar
 * and the phone header show the mark at once. */
export function LogoMark({ size = 22 }: { size?: number }) {
  const id = `spg-${useId().replace(/:/g, "")}`;
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="3" y1="29" x2="29" y2="3">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#22c55e" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="28" height="28" rx="8" fill={`url(#${id})`} />
      <polyline points="6,17 9.5,17 12,8 15.5,24 18,13.5 19.8,17 26,17" fill="none" stroke="#0b0b0f" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
