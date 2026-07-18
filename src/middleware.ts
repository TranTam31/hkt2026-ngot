import { NextResponse, type NextRequest } from "next/server";

// Đường dẫn công khai (không cần đăng nhập).
const PUBLIC = ["/login", "/register"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const hasSession = !!req.cookies.get("uid")?.value;

  const isPublic = PUBLIC.some(
    (p) => pathname === p || pathname.startsWith(p + "/"),
  );

  // Chưa đăng nhập + vào trang cần auth → về /login.
  if (!hasSession && !isPublic) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // Đã đăng nhập mà vào /login hoặc /register → về trang chat (/ask).
  if (hasSession && isPublic) {
    const url = req.nextUrl.clone();
    url.pathname = "/ask";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

// Bỏ qua static, ảnh, api. (API tự kiểm tra session nếu cần.)
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api).*)"],
};
