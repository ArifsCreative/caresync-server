import mongoose from "mongoose";
import request from "supertest";
import { expect, it } from "vitest";
import app from "../src/app.js";
import { signToken } from "../src/modules/auth/auth.tokens.js";
import { UserModel } from "../src/modules/users/user.model.js";
import { describeWithDatabase } from "./helpers.js";

let counter = 0;
const newPerson = (extra = {}) => ({
  name: "Nusrat Jahan",
  email: `person${++counter}@example.com`,
  password: "Secret1",
  role: "patient",
  ...extra,
});
const register = (body: object) => request(app).post("/api/auth/register").send(body);
const login = (body: object) => request(app).post("/api/auth/login").send(body);
const cookieOf = (res: request.Response) => res.headers["set-cookie"]?.[0] ?? "";

describeWithDatabase("accounts", () => {
  it("registers a patient, logs in at once and hides private fields", async () => {
    const person = newPerson();
    const res = await register({ ...person, email: person.email.toUpperCase() });
    expect(res.status).toBe(201);
    expect(res.body.data.user).toEqual({
      id: expect.any(String),
      name: person.name,
      email: person.email,
      role: "patient",
      avatarUrl: null,
    });
    expect(cookieOf(res)).toMatch(/HttpOnly.*SameSite=Lax/);

    const session = await request(app).get("/api/auth/session").set("Cookie", cookieOf(res));
    expect(session.body.data.user.email).toBe(person.email);
    expect(session.headers["cache-control"]).toBe("no-store");
  });

  it("stores a salted hash, never the password", async () => {
    const [a, b] = [newPerson(), newPerson()];
    await register(a);
    await register(b);
    const users = await UserModel.find({ email: mongoose.trusted({ $in: [a.email, b.email] }) }).select(
      "+passwordHash",
    );
    expect(users[0]?.passwordHash).toMatch(/^scrypt\$/);
    expect(users[0]?.passwordHash).not.toBe(users[1]?.passwordHash);
  });

  it.each(["admin", "superuser", undefined])("refuses the role %s at registration", async (role) => {
    const res = await register(newPerson({ role }));
    expect(res.status).toBe(400);
    expect(res.body.errors[0].field).toBe("role");
  });

  it("ignores extra fields such as status", async () => {
    const person = newPerson({ status: "suspended", googleId: "123" });
    await register(person);
    const user = await UserModel.findOne({ email: person.email }).select("+googleId");
    expect(user?.status).toBe("active");
    expect(user?.googleId).toBeUndefined();
  });

  it.each(["Ab1", "lowercase", "UPPERCASE"])("refuses the weak password %s", async (password) => {
    const res = await register(newPerson({ password }));
    expect(res.status).toBe(400);
    expect(res.body.errors[0].field).toBe("password");
  });

  it.each(["javascript:alert(1)", "http://example.com/a.png"])("refuses the image link %s", async (avatarUrl) => {
    expect((await register(newPerson({ avatarUrl }))).status).toBe(400);
  });

  it("lets only one of two simultaneous sign-ups with the same email win", async () => {
    const person = newPerson();
    const statuses = (await Promise.all([register(person), register(person)])).map((res) => res.status);
    expect(statuses.sort()).toEqual([201, 409]);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const person = newPerson();
    await register(person);
    const wrong = await login({ email: person.email, password: "Wrong1x" });
    const unknown = await login({ email: "nobody@example.com", password: "Wrong1x" });
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it("refuses a query object in place of an email", async () => {
    const res = await login({ email: { $gt: "" }, password: { $gt: "" } });
    expect(res.status).toBe(400);
  });

  it("blocks password guessing after 10 tries", async () => {
    const person = newPerson();
    await register(person);
    const guesses = Array.from({ length: 10 }, () => login({ email: person.email, password: "Wrong1x" }));
    expect((await Promise.all(guesses)).every((res) => res.status === 401)).toBe(true);
    const blocked = await login({ email: person.email, password: person.password });
    expect(blocked.status).toBe(429);
    expect(blocked.body.message).toMatch(/try again in \d+ minute/);
  });

  it("ends a session as soon as the account is suspended", async () => {
    const person = newPerson();
    const cookie = cookieOf(await register(person));
    await UserModel.updateOne({ email: person.email }, { status: "suspended" });
    const session = await request(app).get("/api/auth/session").set("Cookie", cookie);
    expect(session.body.data.user).toBeNull();
    expect((await login(person)).status).toBe(403);
  });

  it("treats a changed, foreign or wrong-purpose token as logged out", async () => {
    const res = await register(newPerson());
    const real = cookieOf(res).split(";")[0] ?? "";
    const wrongPurpose = await signToken("google-signup", { sub: res.body.data.user.id }, 60);
    for (const cookie of [`${real.slice(0, -3)}abc`, "caresync_session=x", `caresync_session=${wrongPurpose}`]) {
      const session = await request(app).get("/api/auth/session").set("Cookie", cookie);
      expect(session.body.data.user).toBeNull();
    }
  });

  it("refuses changes sent from another website", async () => {
    const res = await request(app).post("/api/auth/logout").set("Origin", "https://evil.example");
    expect(res.status).toBe(403);
    const own = await request(app).post("/api/auth/logout").set("Origin", "http://localhost:3000");
    expect(own.status).toBe(200);
    expect(cookieOf(own)).toMatch(/caresync_session=;/);
  });
});
