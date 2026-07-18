import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { syncState, users } from "@/lib/db/schema";
import { exchangeCode } from "@/lib/connectors/gmail-oauth";
import { appBaseUrl } from "@/lib/utils";

export const runtime = "nodejs";

/** Google gọi lại sau khi user cấp quyền → đổi code lấy token, lưu lại. */
export async function GET(req: Request) {
  const base = appBaseUrl();
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const userId = url.searchParams.get("state"); // = userId đã set khi connect
  const err = url.searchParams.get("error");

  if (err) {
    return NextResponse.redirect(`${base}/capture?gmail=denied`);
  }
  if (!code || !userId) {
    return NextResponse.redirect(`${base}/capture?gmail=error`);
  }

  try {
    const tokens = await exchangeCode(code);
    const account = tokens.email ?? "unknown";

    // Lưu email vào users.email (manh mối identity CỨNG cho chính user này).
    if (tokens.email) {
      await db
        .update(users)
        .set({ email: tokens.email })
        .where(eq(users.id, userId));
    }

    // Upsert sync_state (một dòng mỗi user+gmail+account).
    const [existing] = await db
      .select()
      .from(syncState)
      .where(
        and(
          eq(syncState.userId, userId),
          eq(syncState.sourceType, "gmail"),
          eq(syncState.account, account),
        ),
      )
      .limit(1);

    if (existing) {
      await db
        .update(syncState)
        .set({
          accessToken: tokens.accessToken,
          // Giữ refresh token cũ nếu Google không trả về lần này.
          refreshToken: tokens.refreshToken ?? existing.refreshToken,
          tokenExpiry: tokens.expiry,
        })
        .where(eq(syncState.id, existing.id));
    } else {
      await db.insert(syncState).values({
        userId,
        sourceType: "gmail",
        account,
        accessToken: tokens.accessToken,
        refreshToken: tokens.refreshToken,
        tokenExpiry: tokens.expiry,
        filterLabel: "AIV", // mặc định demo; có thể cho user đổi sau
      });
    }

    return NextResponse.redirect(`${base}/capture?gmail=connected`);
  } catch (e) {
    console.error("Gmail callback lỗi:", e);
    return NextResponse.redirect(`${base}/capture?gmail=error`);
  }
}
