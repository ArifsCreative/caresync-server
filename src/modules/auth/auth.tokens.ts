import type { CookieOptions, Response } from "express";
import { jwtVerify, SignJWT } from "jose";
import { env } from "../../config/env.js";

const secret = new TextEncoder().encode(env.JWT_SECRET);

/** The purpose is stored as the audience, so one kind of token can never be used as another. */
type Purpose = "session" | "google-login" | "google-signup";

export async function signToken(purpose: Purpose, claims: Record<string, unknown>, maxAgeSeconds: number) {
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256" })
    .setAudience(purpose)
    .setIssuedAt()
    .setExpirationTime(`${maxAgeSeconds}s`)
    .sign(secret);
}

/** Returns the claims, or null when the token is missing, changed, expired or made for another purpose. */
export async function readToken(purpose: Purpose, token: unknown): Promise<Record<string, unknown> | null> {
  if (typeof token !== "string") return null;
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"], audience: purpose });
    return payload;
  } catch {
    return null;
  }
}

export const SESSION_COOKIE = "caresync_session";
const SESSION_SECONDS = 7 * 24 * 60 * 60;

export const cookieOptions: CookieOptions = {
  httpOnly: true, // page scripts cannot read it
  secure: env.NODE_ENV === "production", // HTTPS only on the live site
  sameSite: "lax", // not sent when another website posts to us
  path: "/",
};

export async function startSession(res: Response, userId: string) {
  const token = await signToken("session", { sub: userId }, SESSION_SECONDS);
  res.cookie(SESSION_COOKIE, token, { ...cookieOptions, maxAge: SESSION_SECONDS * 1000 });
}

export function endSession(res: Response) {
  res.clearCookie(SESSION_COOKIE, cookieOptions);
}
