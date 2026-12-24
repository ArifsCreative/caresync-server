import request from "supertest";
import { beforeAll, expect, it } from "vitest";
import app from "../src/app.js";
import { signToken } from "../src/modules/auth/auth.tokens.js";
import { UserModel, type UserRole } from "../src/modules/users/user.model.js";
import { describeWithDatabase } from "./helpers.js";

async function cookieFor(role: UserRole) {
  const user = await UserModel.create({ name: `Test ${role}`, email: `${role}@example.com`, role });
  return `caresync_session=${await signToken("session", { sub: user.id }, 60)}`;
}

describeWithDatabase("role checks on /api/admin", () => {
  const cookies = {} as Record<UserRole, string>;
  beforeAll(async () => {
    for (const role of ["patient", "operator", "admin"] as const) cookies[role] = await cookieFor(role);
  });
  const overview = (cookie = "") => request(app).get("/api/admin/overview").set("Cookie", cookie);

  it("answers 401 without a login", async () => {
    expect((await overview()).status).toBe(401);
  });

  it.each(["patient", "operator"] as const)("answers 403 to a %s", async (role) => {
    expect((await overview(cookies[role])).status).toBe(403);
  });

  it("answers an admin", async () => {
    const res = await overview(cookies.admin);
    expect(res.status).toBe(200);
    expect(res.body.data.users).toEqual({ patient: 1, operator: 1, admin: 1 });
    expect(res.body.data.doctors).toEqual({ pending: 0, approved: 0, rejected: 0, suspended: 0 });
  });

  it("guards admin addresses that do not exist too", async () => {
    expect((await request(app).get("/api/admin/anything")).status).toBe(401);
  });

  it("applies a role change to a session that is already open", async () => {
    await UserModel.updateOne({ email: "admin@example.com" }, { role: "patient" });
    expect((await overview(cookies.admin)).status).toBe(403);
  });

  it("answers 403 to a suspended account and 401 to a deleted one", async () => {
    await UserModel.updateOne({ email: "admin@example.com" }, { role: "admin", status: "suspended" });
    expect((await overview(cookies.admin)).status).toBe(403);
    await UserModel.deleteOne({ email: "admin@example.com" });
    expect((await overview(cookies.admin)).status).toBe(401);
  });
});
