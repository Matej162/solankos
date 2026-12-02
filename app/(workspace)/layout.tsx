import { cookies } from "next/headers";
import { Shell } from "@/components/Shell";

export default async function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const theme = (await cookies()).get("pulse_theme")?.value === "light" ? "light" : "dark";
  return <Shell theme={theme}>{children}</Shell>;
}
