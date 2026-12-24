import { exportJWK, generateKeyPair, SignJWT } from "jose";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { safePath } from "../src/modules/auth/google.controller.js";
import { signToken } from "../src/modules/auth/auth.tokens.js";
import { UserModel } from "../src/modules/users/user.model.js";
import { describeWithDatabase } from "./helpers.js";

describe("safePath", () => {
  it.each(["//evil.example", "https://evil.example", "/\\evil.example", "/\t/evil.example", undefined, ["/a"]])(
    "refuses %s",
    (value) => expect(safePath(value)).toBe("/dashboard"),
  );
  it("keeps a path on our own site", () => expect(safePath("/doctors?city=Dhaka")).toBe("/doctors?city=Dhaka"));
});

/** A stand-in for Google that signs identities with its own key. */
let google: Awaited<ReturnType<typeof generateKeyPair>>;
let identity: Record<string, unknown> = {};
let signingKey: typeof google.privateKey;

const pickCookie = (res: request.Response, name: string) =>
  ((res.headers["set-cookie"] as unknown as string[] | undefined) ?? [])
    .find((cookie) => cookie.startsWith(`${name}=`) && !cookie.startsWith(`${name}=;`))
    ?.split(";")[0] ?? "";

async function loginWithGoogle(claims: Record<string, unknown>, options: { state?: string } = {}) {
  const start = await request(app).get("/api/auth/google?next=/doctors");
  const query = new URL(start.headers.location ?? "").searchParams;
  identity = { nonce: query.get("nonce"), aud: "test-client", email_verified: true, name: "Rafi Ahmed", ...claims };
  return request(app)
    .get("/api/auth/google/callback")
    .query({ code: "abc", state: options.state ?? query.get("state") })
    .set("Cookie", pickCookie(start, "caresync_google"));
}

describeWithDatabase("Google login", () => {
  beforeAll(async () => {
    google = await generateKeyPair("RS256");
    signingKey = google.privateKey;
    const jwk = { ...(await exportJWK(google.publicKey)), kid: "k1", alg: "RS256" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string | URL) => {
      if (String(url).includes("/certs")) return Response.json({ keys: [jwk] });
      const idToken = await new SignJWT(identity)
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer("https://accounts.google.com")
        .setExpirationTime("5m")
        .sign(signingKey);
      return Response.json({ id_token: idToken });
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("asks a new person for a role, creates the account, then logs straight in next time", async () => {
    const first = await loginWithGoogle({ sub: "g1", email: "Rafi@Example.com" });
    expect(first.headers.location).toBe("http://localhost:3000/register/google");
    expect(await UserModel.countDocuments({ email: "rafi@example.com" })).toBe(0);

    const signup = pickCookie(first, "caresync_signup");
    const complete = (role: string) =>
      request(app).post("/api/auth/google/complete").set("Cookie", signup).send({ role });
    expect((await complete("admin")).status).toBe(400);
    const done = await complete("operator");
    expect(done.status).toBe(201);
    expect(done.body.data.user).toMatchObject({ email: "rafi@example.com", role: "operator" });
    expect((await complete("patient")).status).toBe(409);

    const second = await loginWithGoogle({ sub: "g1", email: "rafi@example.com" });
    expect(second.headers.location).toBe("http://localhost:3000/doctors");
    expect(pickCookie(second, "caresync_session")).not.toBe("");
  });

  it("does not take over a password account with the same email", async () => {
    await UserModel.create({ name: "Someone", email: "taken@example.com", role: "patient", passwordHash: "x" });
    const res = await loginWithGoogle({ sub: "g2", email: "taken@example.com" });
    expect(res.headers.location).toContain("/login?google=email-taken");
    expect(pickCookie(res, "caresync_session")).toBe("");
  });

  it("keeps Google out of an admin account that has a password", async () => {
    await UserModel.create({ name: "A", email: "a@example.com", role: "admin", googleId: "g5", passwordHash: "x" });
    const res = await loginWithGoogle({ sub: "g5", email: "a@example.com" });
    expect(res.headers.location).toContain("/login?google=email-taken");
    expect(pickCookie(res, "caresync_session")).toBe("");
  });

  it("ends logins from before the admin account was reset", async () => {
    const user = await UserModel.create({ name: "B", email: "b@example.com", role: "admin" });
    const cookie = `caresync_session=${await signToken("session", { sub: user.id }, 600)}`;
    const visit = async () => (await request(app).get("/api/admin/overview").set("Cookie", cookie)).status;
    expect(await visit()).toBe(200);
    await UserModel.updateOne({ _id: user._id }, { sessionsValidFrom: new Date(Date.now() + 5000) });
    expect(await visit()).toBe(401);
  });

  it("refuses a suspended account", async () => {
    await UserModel.create({ name: "S", email: "s@example.com", role: "patient", googleId: "g3", status: "suspended" });
    const res = await loginWithGoogle({ sub: "g3", email: "s@example.com" });
    expect(res.headers.location).toContain("google=suspended");
  });

  it.each([
    ["another state", {}, { state: "wrong" }],
    ["another nonce", { nonce: "wrong" }, {}],
    ["another app", { aud: "other-app" }, {}],
    ["an unverified email", { email_verified: false }, {}],
  ])("refuses a reply with %s", async (_name, claims, options) => {
    const res = await loginWithGoogle({ sub: "g4", email: "new@example.com", ...claims }, options);
    expect(res.headers.location).toContain("google=failed");
  });

  it("refuses an identity that Google did not sign", async () => {
    signingKey = (await generateKeyPair("RS256")).privateKey;
    const res = await loginWithGoogle({ sub: "g5", email: "forged@example.com" });
    expect(res.headers.location).toContain("google=failed");
    signingKey = google.privateKey;
  });

  it("handles a visitor who cancels on Google's page", async () => {
    const res = await request(app).get("/api/auth/google/callback?error=access_denied");
    expect(res.headers.location).toContain("google=cancelled");
  });
});
