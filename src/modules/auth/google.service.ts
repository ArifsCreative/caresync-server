import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { z } from "zod";
import { env } from "../../config/env.js";

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const googleKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

// Google returns to the website's own address, so the login cookie belongs to the website.
const redirectUri = `${env.CLIENT_ORIGIN}/api/auth/google/callback`;

/** Kept in a signed cookie while the visitor is on Google's page. */
export const googleAttemptSchema = z.object({
  state: z.string(),
  nonce: z.string(),
  verifier: z.string(),
  next: z.string(),
});
export type GoogleAttempt = z.infer<typeof googleAttemptSchema>;

const googleProfileSchema = z.object({
  sub: z.string().min(1),
  email: z.email().toLowerCase(),
  email_verified: z.literal(true),
  name: z.string().trim().min(1).max(80).catch("CareSync member"),
  picture: z
    .url({ protocol: /^https$/ })
    .optional()
    .catch(undefined),
});

export interface GoogleProfile {
  googleId: string;
  email: string;
  name: string;
  avatarUrl?: string;
}

export function isGoogleConfigured() {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

export function createGoogleAttempt(next: string): { attempt: GoogleAttempt; url: string } {
  const random = () => randomBytes(32).toString("base64url");
  const attempt = { state: random(), nonce: random(), verifier: random(), next };
  const query = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID ?? "",
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge: createHash("sha256").update(attempt.verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  return { attempt, url: `${AUTHORIZE_URL}?${query}` };
}

/** Exchanges Google's one-time code and checks the signed identity that comes back. */
export async function fetchGoogleProfile(code: string, attempt: GoogleAttempt): Promise<GoogleProfile> {
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID ?? "",
      client_secret: env.GOOGLE_CLIENT_SECRET ?? "",
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: attempt.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Google refused the login code (${response.status}).`);

  const { id_token: idToken } = z.object({ id_token: z.string() }).parse(await response.json());
  const { payload } = await jwtVerify(idToken, googleKeys, {
    algorithms: ["RS256"],
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: env.GOOGLE_CLIENT_ID,
  });
  if (payload.nonce !== attempt.nonce) throw new Error("The Google reply belongs to another login attempt.");

  const profile = googleProfileSchema.parse(payload);
  return { googleId: profile.sub, email: profile.email, name: profile.name, avatarUrl: profile.picture };
}
