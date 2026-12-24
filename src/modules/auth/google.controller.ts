import type { RequestHandler, Response } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";
import { toPublicUser, UserModel } from "../users/user.model.js";
import { signupRoleSchema } from "./auth.schema.js";
import { createUser } from "./auth.service.js";
import { cookieOptions, readToken, signToken, startSession } from "./auth.tokens.js";
import { createGoogleAttempt, fetchGoogleProfile, googleAttemptSchema, isGoogleConfigured } from "./google.service.js";

const ATTEMPT_COOKIE = "caresync_google";
const SIGNUP_COOKIE = "caresync_signup";
const TEN_MINUTES = 10 * 60;

/** The website turns these codes into messages, so no outside text is ever shown. */
type LoginProblem = "unavailable" | "cancelled" | "failed" | "email-taken" | "suspended";

const signupSchema = z.object({
  googleId: z.string(),
  email: z.string(),
  name: z.string(),
  avatarUrl: z.string().optional(),
});

function backToLogin(res: Response, problem: LoginProblem) {
  res.redirect(303, `${env.CLIENT_ORIGIN}/login?google=${problem}`);
}

/** Accepts only a path on our own website, so a login link cannot send people elsewhere. */
export function safePath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/dashboard";
  const url = new URL(value, env.CLIENT_ORIGIN);
  return url.origin === new URL(env.CLIENT_ORIGIN).origin ? url.pathname + url.search : "/dashboard";
}

async function setShortCookie(res: Response, name: string, purpose: "google-login" | "google-signup", data: object) {
  const token = await signToken(purpose, { ...data }, TEN_MINUTES);
  res.cookie(name, token, { ...cookieOptions, maxAge: TEN_MINUTES * 1000 });
}

export const startGoogleLogin: RequestHandler = async (req, res) => {
  if (!isGoogleConfigured()) return backToLogin(res, "unavailable");
  const { attempt, url } = createGoogleAttempt(safePath(req.query.next));
  await setShortCookie(res, ATTEMPT_COOKIE, "google-login", attempt);
  res.redirect(303, url);
};

export const finishGoogleLogin: RequestHandler = async (req, res) => {
  const attempt = googleAttemptSchema.safeParse(await readToken("google-login", req.cookies[ATTEMPT_COOKIE]));
  res.clearCookie(ATTEMPT_COOKIE, cookieOptions);

  if (req.query.error) return backToLogin(res, "cancelled");
  if (!attempt.success || typeof req.query.code !== "string" || req.query.state !== attempt.data.state) {
    return backToLogin(res, "failed");
  }

  const profile = await fetchGoogleProfile(req.query.code, attempt.data).catch((error: unknown) => {
    console.error("Google login failed:", error instanceof Error ? error.message : "unknown reason");
    return null;
  });
  if (!profile) return backToLogin(res, "failed");

  const user = await UserModel.findOne({ googleId: profile.googleId }).select("+passwordHash");
  if (user) {
    // The email of an admin account may be a demo address that somebody else owns at Google.
    if (user.role === "admin" && user.passwordHash) return backToLogin(res, "email-taken");
    if (user.status !== "active") return backToLogin(res, "suspended");
    await startSession(res, user.id);
    return res.redirect(303, env.CLIENT_ORIGIN + attempt.data.next);
  }

  // Emails are not verified at registration, so a password account may belong to someone else.
  // Joining the two silently would let that person into the Google owner's account.
  if (await UserModel.exists({ email: profile.email })) return backToLogin(res, "email-taken");

  await setShortCookie(res, SIGNUP_COOKIE, "google-signup", profile);
  res.redirect(303, `${env.CLIENT_ORIGIN}/register/google`);
};

/** Creates the account once a new Google visitor has chosen patient or doctor. */
export const completeGoogleSignup: RequestHandler = async (req, res) => {
  const { role } = z.object({ role: signupRoleSchema }).parse(req.body);
  const profile = signupSchema.safeParse(await readToken("google-signup", req.cookies[SIGNUP_COOKIE]));
  if (!profile.success) throw new AppError(401, "Your Google sign-up has expired. Please start again.");

  const user = await createUser({ ...profile.data, role });
  res.clearCookie(SIGNUP_COOKIE, cookieOptions);
  await startSession(res, user.id);
  res.status(201).json({ success: true, message: "Your account is ready.", data: { user: toPublicUser(user) } });
};
