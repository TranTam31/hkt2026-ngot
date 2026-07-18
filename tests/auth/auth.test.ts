import assert from "node:assert/strict";
import test from "node:test";
import {
  hashPassword,
  passwordNeedsUpgrade,
  verifyPassword,
} from "../../src/lib/auth/password";
import {
  createSessionToken,
  SessionTokenError,
  verifySessionToken,
} from "../../src/lib/auth/session-token";

const SECRET = "test-session-secret-with-at-least-thirty-two-bytes";
const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOW = new Date("2026-07-18T10:00:00.000Z");

test("password được hash và kiểm tra constant-time-compatible", async () => {
  const stored = await hashPassword("correct horse battery staple");
  assert.equal(passwordNeedsUpgrade(stored), false);
  assert.equal(await verifyPassword("correct horse battery staple", stored), true);
  assert.equal(await verifyPassword("wrong", stored), false);
});

test("plaintext legacy vẫn đăng nhập được để tự nâng cấp một lần", async () => {
  assert.equal(passwordNeedsUpgrade("123456"), true);
  assert.equal(await verifyPassword("123456", "123456"), true);
  assert.equal(await verifyPassword("654321", "123456"), false);
});

test("session ký đúng user và hết hạn fail closed", () => {
  const token = createSessionToken({
    userId: USER_ID,
    secret: SECRET,
    ttlSeconds: 60,
    now: NOW,
  });
  assert.equal(
    verifySessionToken({ token, secret: SECRET, now: NOW }).userId,
    USER_ID,
  );
  assert.throws(
    () =>
      verifySessionToken({
        token,
        secret: SECRET,
        now: NOW.getTime() + 60_000,
      }),
    SessionTokenError,
  );
});

test("session bị sửa user hoặc signature đều bị từ chối", () => {
  const token = createSessionToken({ userId: USER_ID, secret: SECRET, now: NOW });
  assert.throws(
    () =>
      verifySessionToken({
        token: token.replace(USER_ID, "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"),
        secret: SECRET,
        now: NOW,
      }),
    SessionTokenError,
  );
  assert.throws(
    () => verifySessionToken({ token: `${token}x`, secret: SECRET, now: NOW }),
    SessionTokenError,
  );
});
