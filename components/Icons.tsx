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
/* One icon per page (sidebar, 3 December 2026) */
export const IconSpark = ({ size }: P) => (<svg {...base(size)}><path d="M8 2v3M8 11v3M2 8h3M11 8h3M4.2 4.2l1.6 1.6M10.2 10.2l1.6 1.6M4.2 11.8l1.6-1.6M10.2 5.8l1.6-1.6" /></svg>);
export const IconCurve = ({ size }: P) => (<svg {...base(size)}><path d="M2 2v12h12" /><path d="M4 4.5c1.5 0 2 4 4 5.5s3.5 1.5 5 1.5" /></svg>);
export const IconDice = ({ size }: P) => (<svg {...base(size)}><rect x="2.5" y="2.5" width="11" height="11" rx="2.5" /><circle cx="5.7" cy="5.7" r="0.6" fill="currentColor" /><circle cx="10.3" cy="10.3" r="0.6" fill="currentColor" /><circle cx="8" cy="8" r="0.6" fill="currentColor" /></svg>);
export const IconRocket = ({ size }: P) => (<svg {...base(size)}><path d="M9.5 2.5c2.3-.3 4 1.4 4 1.4s.3 3.2-2.4 5.9L8 12.9 3.1 8l3.1-3.1C7.5 3.6 8.4 2.7 9.5 2.5Z" /><circle cx="10.2" cy="5.8" r="1.1" /><path d="M3.1 8 1.8 9.3l2.4.6M8 12.9l-1.3 1.3-.6-2.4" /></svg>);
export const IconBank = ({ size }: P) => (<svg {...base(size)}><path d="M2 6 8 2.5 14 6M3 13.5h10M4 6.5v5M8 6.5v5M12 6.5v5" /></svg>);
export const IconCalendar = ({ size }: P) => (<svg {...base(size)}><rect x="2.5" y="3.5" width="11" height="10" rx="1.5" /><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" /></svg>);
export const IconEmbed =({ size }: P) => (<svg {...base(size)}><path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" /></svg>);
export const IconChart = ({ size }: P) => (<svg {...base(size)}><path d="M2 13.5h12" /><path d="M2.5 10.5 6 7l2.5 2.5L13.5 4" /></svg>);
export const IconClose = ({ size }: P) => (<svg {...base(size)}><path d="M4 4l8 8M12 4l-8 8" /></svg>);
