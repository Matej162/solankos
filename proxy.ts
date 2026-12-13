import { NextResponse, type NextRequest } from "next/server";

/**
 * A shared link may name the survival definition (13 December 2026, Matej): ?def=strict or ?def=default (Loose).
 * It becomes the visitor's choice, as if picked in the sidebar: the pulse_def cookie is set for this request (so the
 * page, the sidebar and the shared-link card all read it) and on the response (so it stays). The sidebar switch drops
 * the parameter from the address, so it keeps working. Without the parameter nothing changes.
 */
export function proxy(request: NextRequest) {
  const def = request.nextUrl.searchParams.get("def");
  if (def !== "strict" && def !== "default") return NextResponse.next();
  request.cookies.set("pulse_def", def);
  const response = NextResponse.next({ request: { headers: request.headers } });
  response.cookies.set({ name: "pulse_def", value: def, path: "/", maxAge: 31_536_000, sameSite: "lax" });
  return response;
}

export const config = { matcher: [{ source: "/((?!api|_next|embed).*)", has: [{ type: "query", key: "def" }] }] };
