/** Small line icons drawn for Solana Pulse (16 px, currentColor). */
type P = { size?: number };
const base = (size = 16) => ({ width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true });

export const IconGrid = ({ size }: P) => (<svg {...base(size)}><rect x="2" y="2" width="5" height="5" rx="1" /><rect x="9" y="2" width="5" height="5" rx="1" /><rect x="2" y="9" width="5" height="5" rx="1" /><rect x="9" y="9" width="5" height="5" rx="1" /></svg>);
export const IconSearch = ({ size }: P) => (<svg {...base(size)}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5 14 14" /></svg>);
export const IconNews = ({ size }: P) => (<svg {...base(size)}><path d="M3 4h10M3 8h10M3 12h6" /></svg>);
export const IconReport = ({ size }: P) => (<svg {...base(size)}><rect x="3" y="2" width="10" height="12" rx="1.5" /><path d="M6 6h4M6 9h4M6 12h2" /></svg>);
export const IconMethod = ({ size }: P) => (<svg {...base(size)}><path d="M8 2 14 8 8 14 2 8Z" /></svg>);
export const IconSettings = ({ size }: P) => (<svg {...base(size)}><circle cx="8" cy="8" r="2.2" /><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1" /></svg>);
export const IconPanel = ({ size }: P) => (<svg {...base(size)}><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M6 2.5v11" /></svg>);
export const IconMenu = ({ size }: P) => (<svg {...base(size)}><path d="M2.5 4h11M2.5 8h11M2.5 12h11" /></svg>);
export const IconEmbed = ({ size }: P) => (<svg {...base(size)}><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" /></svg>);
