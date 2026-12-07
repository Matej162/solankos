import { launchpadColor, launchpadLogo, launchpadName } from "@/lib/launchpads";

/**
 * The mark of a launchpad next to its name in tables, legends, chips and tooltips: its platform token's logo with a ring
 * in the launchpad's series colour (so it still matches the chart lines), or the colour square when there is no logo.
 * "all" is the weighted mix of all launchpads.
 */
export function LaunchpadMark({ id, size = 14 }: { id: string; size?: number }) {
  if (id === "all") return <span className="lp-mark" style={{ width: size - 4, height: size - 4, margin: 2, borderRadius: 3, background: "linear-gradient(135deg, #9945ff, #14f195)" }} aria-hidden />;
  const logo = launchpadLogo(id);
  if (!logo) return <span className="lp-mark" style={{ width: size - 4, height: size - 4, margin: 2, borderRadius: 3, background: launchpadColor(id) }} aria-hidden />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="lp-mark" src={logo.src} width={size} height={size} alt="" title={`${launchpadName(id)} · ${logo.token} token logo (CoinGecko)`} style={{ borderRadius: "50%", boxShadow: `0 0 0 1.5px ${launchpadColor(id)}` }} />;
}

/** Mark and name together. */
export function LaunchpadLabel({ id, name, size }: { id: string; name?: React.ReactNode; size?: number }) {
  return <span className="lp-label"><LaunchpadMark id={id} size={size} />{name ?? launchpadName(id)}</span>;
}
