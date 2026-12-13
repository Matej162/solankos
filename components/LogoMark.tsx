import { useId } from "react";

/** The Solankos mark (13 December 2026, Matej: "Survival bars" from design/Solana Pulse Logos): four bars shrinking
 * fast to almost nothing, cut into a purple-to-green tile. The same drawing as app/icon.svg; the gradient id is per instance, as the sidebar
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
      {[[7.5, 8, 16], [12.5, 14, 10], [17.5, 19, 5], [22.5, 21.6, 2.4]].map(([x, y, h]) => <rect key={x} x={x} y={y} width="3.4" height={h} rx="1.2" fill="#0b0b0f" />)}
    </svg>
  );
}
