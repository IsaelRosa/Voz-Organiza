import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import crypto from "crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { DEMO_EMAIL } from "@/lib/demo-account";
import { requiresSignupCode } from "@/lib/signup-policy";
import {
  users,
  appSettings,
  shoppingLists,
  assistantContext,
} from "@/db/schema";

const SESSION_COOKIE_NAME = "voz_organiza_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

let cachedSecret: Uint8Array | null = null;

async function getJwtSecret(): Promise<Uint8Array> {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 16) {
    return new TextEncoder().encode(process.env.JWT_SECRET);
  }
  if (cachedSecret) {
    return cachedSecret;
  }

  const existing = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "jwt_signing_secret"))
    .limit(1);

  if (existing.length > 0 && existing[0].value) {
    cachedSecret = new TextEncoder().encode(existing[0].value);
    return cachedSecret;
  }

  const generated = crypto.randomBytes(48).toString("hex");
  await db
    .insert(appSettings)
    .values({ key: "jwt_signing_secret", value: generated })
    .onConflictDoNothing();

  const finalRow = await db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, "jwt_signing_secret"))
    .limit(1);

  const secretStr = finalRow[0]?.value || generated;
  cachedSecret = new TextEncoder().encode(secretStr);
  return cachedSecret;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function createSessionToken(userId: number, email: string): Promise<string> {
  const secret = await getJwtSecret();
  return new SignJWT({ sub: String(userId), email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(secret);
}

export async function verifySessionToken(
  token: string
): Promise<{ userId: number; email: string } | null> {
  try {
    const secret = await getJwtSecret();
    const { payload } = await jwtVerify(token, secret);
    const userId = Number(payload.sub);
    const email = typeof payload.email === "string" ? payload.email : "";
    if (!Number.isInteger(userId) || userId <= 0 || !email) {
      return null;
    }
    return { userId, email };
  } catch {
    return null;
  }
}

export async function setSessionCookie(token: string) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getSessionUser() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  const verified = await verifySessionToken(token);
  if (!verified || (requiresSignupCode() && verified.email === DEMO_EMAIL)) {
    return null;
  }

  const found = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      timezone: users.timezone,
      themePreference: users.themePreference,
      ttsEnabled: users.ttsEnabled,
      phoneNumber: users.phoneNumber,
      whatsappOptIn: users.whatsappOptIn,
      smsOptIn: users.smsOptIn,
      defaultReminderOffsets: users.defaultReminderOffsets,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, verified.userId))
    .limit(1);

  return found[0] ?? null;
}

export type SessionUser = NonNullable<Awaited<ReturnType<typeof getSessionUser>>>;

export async function ensureUserWorkspace(userId: number) {
  const existingLists = await db
    .select()
    .from(shoppingLists)
    .where(eq(shoppingLists.userId, userId));

  let defaultListId = existingLists.find((l) => l.isDefault)?.id ?? existingLists[0]?.id;

  if (!defaultListId) {
    const [created] = await db
      .insert(shoppingLists)
      .values({
        userId,
        name: "Supermercado",
        icon: "shopping-cart",
        isDefault: true,
      })
      .returning();
    defaultListId = created.id;
  }

  const existingCtx = await db
    .select()
    .from(assistantContext)
    .where(eq(assistantContext.userId, userId))
    .limit(1);

  if (existingCtx.length === 0) {
    await db
      .insert(assistantContext)
      .values({
        userId,
        lastShoppingListId: defaultListId,
      })
      .onConflictDoNothing();
  }

  return { defaultListId };
}
