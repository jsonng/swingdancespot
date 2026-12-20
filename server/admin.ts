import fs from "node:fs";
import path from "node:path";
import { randomInt, timingSafeEqual } from "node:crypto";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function randomPasscode(length = 16): string {
  let out = "";
  for (let i = 0; i < length; i += 1) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}

/**
 * Admin passcode: SWINGMAP_ADMIN_PASSCODE if set, otherwise a random 16-char
 * passcode persisted (owner-only) in <root>/.admin-passcode.
 */
export function loadAdminPasscode(file = path.resolve(process.cwd(), ".admin-passcode")): string {
  const fromEnv = process.env.SWINGMAP_ADMIN_PASSCODE?.trim();
  if (fromEnv) return fromEnv;
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing) {
      fs.chmodSync(file, 0o600);
      return existing;
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const fresh = randomPasscode();
  fs.writeFileSync(file, fresh + "\n", { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  return fresh;
}

export function passcodeMatches(provided: string | null, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) {
    // Still compare to keep timing roughly constant, then fail.
    timingSafeEqual(b, b);
    return false;
  }
  return timingSafeEqual(a, b);
}
