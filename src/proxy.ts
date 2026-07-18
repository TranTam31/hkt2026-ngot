import { NextResponse, type NextRequest } from "next/server";
import { verifySessionToken } from "@/lib/auth/session-token";

const PUBLIC = ["/login", "/register"];

function hasValidSession(req: NextRequest): boolean {
  const token = req.cookies.get("uid")?.value;
  if (!token) return false;
  const secret =
    process.env.AUTH_SESSION_SECRET ??
    (process.env.NODE_ENV !== "production"
      ? process.env.WORK_INTENT_TOKEN_SECRET ?? process.env.GEMINI_API_KEY
      : undefined) ??
    "";
  if (!secret) return false;
  try {
    verifySessionToken({ token, secret });
    return true;
  } catch {
    return false;
  }
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSession = hasValidSession(req);
  const isPublic = PUBLIC.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );

  if (!hasSession && !isPublic) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (hasSession && isPublic) {
    const url = req.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

// API tự enforce actor + permission ở server boundary.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api).*)"],
};
