import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { explainConnectionError } from "../src/config/database.js";

vi.mock("../src/config/database.js", async (importActual) => ({
  ...(await importActual<typeof import("../src/config/database.js")>()),
  connectDatabase: () => Promise.reject(new Error("offline")),
}));

describe("GET /api/health", () => {
  it("answers 503 instead of crashing when the database is unreachable", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(503);
    expect(res.body.data).toEqual({ api: "up", database: "down" });
  });
});

describe("explainConnectionError", () => {
  it.each([
    ["bad auth : authentication failed", /username or password/],
    ["querySrv ENOTFOUND _mongodb._tcp.cluster0.example.mongodb.net", /address/],
    ["querySrv ECONNREFUSED _mongodb._tcp.cluster0.example.mongodb.net", /turn off the SRV/],
    ["queryTxt ETIMEOUT cluster0.example.mongodb.net", /turn off the SRV/],
    ["Could not connect to any servers. One common reason is that your IP isn't whitelisted", /IP address/],
  ])("explains %s", (message, expected) => {
    expect(explainConnectionError(new Error(message))).toMatch(expected);
  });

  it("never repeats the original message", () => {
    expect(explainConnectionError(new Error("odd failure at user:secret@host"))).not.toContain("secret");
  });
});

describe("routes that need the database", () => {
  it("answer 503 with a clear message while it is offline", async () => {
    const res = await request(app).get("/api/auth/session");
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/try again/);
  });
});
