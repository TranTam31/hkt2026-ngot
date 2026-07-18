import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { buildAuthUrl } from "@/lib/connectors/gmail-oauth";
import { appBaseUrl } from "@/lib/utils";

export const runtime = "nodejs";

/** Bắt đầu OAuth: chuyển hướng người dùng sang màn hình cấp quyền Google. */
export async function GET() {
  const me = await getCurrentUser();
  if (!me) {
    return NextResponse.redirect(new URL("/login", appBaseUrl()));
  }
  try {
    // state = userId để callback biết gắn token cho ai.
    const url = buildAuthUrl(me.id);
    return NextResponse.redirect(url);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Lỗi cấu hình OAuth";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
