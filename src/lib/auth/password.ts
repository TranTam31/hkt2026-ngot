import { pbkdf2, randomBytes, timingSafeEqual } from "node:crypto";

const ALGORITHM = "pbkdf2_sha256";
const ITERATIONS = 210_000;
const KEY_LENGTH = 32;
const DIGEST = "sha256";

function derive(password: string, salt: string, iterations: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    pbkdf2(password, salt, iterations, KEY_LENGTH, DIGEST, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function safeTextEqual(left: string, right: string): boolean {
  const a = Buffer.from(left, "utf8");
  const b = Buffer.from(right, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function hashPassword(password: string): Promise<string> {
  if (!password || password.length > 1_024) {
    throw new Error("Mật khẩu không hợp lệ.");
  }
  const salt = randomBytes(16).toString("base64url");
  const key = await derive(password, salt, ITERATIONS);
  return `${ALGORITHM}$${ITERATIONS}$${salt}$${key.toString("base64url")}`;
}

export function passwordNeedsUpgrade(stored: string): boolean {
  return !stored.startsWith(`${ALGORITHM}$`);
}

/** Hỗ trợ plaintext legacy đúng một lần; login thành công sẽ tự nâng cấp hash. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (!password || password.length > 1_024 || !stored) return false;
  if (passwordNeedsUpgrade(stored)) return safeTextEqual(password, stored);

  const [algorithm, iterationsRaw, salt, expectedRaw, ...extra] = stored.split("$");
  const iterations = Number(iterationsRaw);
  if (
    algorithm !== ALGORITHM ||
    extra.length > 0 ||
    !salt ||
    !expectedRaw ||
    !Number.isInteger(iterations) ||
    iterations < 100_000 ||
    iterations > 1_000_000
  ) {
    return false;
  }
  const actual = await derive(password, salt, iterations);
  let expected: Buffer;
  try {
    expected = Buffer.from(expectedRaw, "base64url");
  } catch {
    return false;
  }
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
