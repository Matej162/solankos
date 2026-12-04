import { cookies } from "next/headers";
import { Shell } from "@/components/Shell";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const theme = jar.get("pulse_theme")?.value === "light" ? "light" : "dark";
  return <Shell theme={theme} def={jar.get("pulse_def")?.value === "default" ? "default" : "strict"}>{children}</Shell>;
}
