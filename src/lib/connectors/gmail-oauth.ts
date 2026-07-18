/**
 * OAuth 2.0 cho Gmail — helper dựng client, sinh URL cấp quyền, đổi code lấy token.
 * Tách riêng khỏi logic đọc mail (gmail.ts) để dễ đọc + test.
 */
import { google } from "googleapis";

// Lấy type OAuth2 client từ chính googleapis (tránh xung đột 2 bản
// google-auth-library lồng nhau).
export type GoogleOAuthClient = InstanceType<typeof google.auth.OAuth2>;

const SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
];

function baseUrl(): string {
  return process.env.APP_BASE_URL ?? "http://localhost:3000";
}

export function redirectUri(): string {
  return `${baseUrl()}/api/connectors/gmail/callback`;
}

/** Dựng OAuth2 client từ env. Ném lỗi rõ ràng nếu thiếu cấu hình. */
export function makeOAuthClient(): GoogleOAuthClient {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      "Thiếu GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trong .env.local (xem .env.example).",
    );
  }
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri());
}

/**
 * URL đưa người dùng tới màn hình cấp quyền Google.
 * `state` mang userId hệ thống để callback biết gắn token cho ai.
 */
export function buildAuthUrl(state: string): string {
  const client = makeOAuthClient();
  return client.generateAuthUrl({
    access_type: "offline", // xin refresh_token
    prompt: "consent", // buộc trả refresh_token cả lần sau
    scope: SCOPES,
    state,
  });
}

export type OAuthTokens = {
  accessToken: string | null;
  refreshToken: string | null;
  expiry: Date | null;
  email: string | null;
};

/** Đổi authorization code (từ callback) lấy token + email tài khoản. */
export async function exchangeCode(code: string): Promise<OAuthTokens> {
  const client = makeOAuthClient();
  const { tokens } = await client.getToken(code);
  client.setCredentials(tokens);

  // Lấy địa chỉ email của tài khoản vừa cấp quyền (manh mối identity cứng).
  let email: string | null = null;
  try {
    const oauth2 = google.oauth2({ version: "v2", auth: client });
    const info = await oauth2.userinfo.get();
    email = info.data.email ?? null;
  } catch {
    // không chặn luồng nếu không lấy được email
  }

  return {
    accessToken: tokens.access_token ?? null,
    refreshToken: tokens.refresh_token ?? null,
    expiry: tokens.expiry_date ? new Date(tokens.expiry_date) : null,
    email,
  };
}

/** Dựng client đã nạp sẵn token để gọi Gmail API. */
export function clientWithToken(tokens: {
  accessToken: string | null;
  refreshToken: string | null;
}): GoogleOAuthClient {
  const client = makeOAuthClient();
  client.setCredentials({
    access_token: tokens.accessToken ?? undefined,
    refresh_token: tokens.refreshToken ?? undefined,
  });
  return client;
}
