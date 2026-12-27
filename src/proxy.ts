import { NextResponse, type NextRequest } from "next/server";
import { authenticate, demoBypass, getToken } from "@/lib/auth";

/** APIs enforce sessions/RBAC inside handle(); pages redirect unauthenticated sessions. */
export async function proxy(req:NextRequest) {
  if (demoBypass()) return NextResponse.next();
  if (req.nextUrl.pathname.startsWith("/api/") || ["/login","/reset"].includes(req.nextUrl.pathname)) return NextResponse.next();
  try {
    if(await authenticate(getToken(req))) return NextResponse.next();
    return NextResponse.redirect(new URL("/login", req.url));
  } catch { return new NextResponse("Application authentication unavailable",{status:503}); }
}
export const config={matcher:["/((?!_next/static|_next/image|favicon.ico).*)"]};
