import { timingSafeEqual } from "node:crypto";

function signupCode() {
  return process.env.APP_SIGNUP_CODE?.trim() || "";
}

export function requiresSignupCode() {
  return Boolean(signupCode());
}

export function acceptsSignupCode(input?: string) {
  const secret = signupCode();
  if (!secret) return true;
  if (secret.length < 20 || !input) return false;
  const expected = Buffer.from(secret);
  const provided = Buffer.from(input);
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}
