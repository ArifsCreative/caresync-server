import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import app from "../src/app.js";
import { errorHandler } from "../src/middleware/error-handler.js";
import { AppError } from "../src/utils/app-error.js";

/** A tiny app whose only route throws the given error. */
function appThatThrows(error: unknown) {
  const testApp = express();
  testApp.get("/", async () => {
    throw error;
  });
  testApp.use(errorHandler);
  return testApp;
}

afterEach(() => vi.restoreAllMocks());

describe("error responses", () => {
  it("returns JSON for an unknown route", async () => {
    const res = await request(app).get("/nothing-here");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, message: "No route matches GET /nothing-here" });
  });

  it("rejects a broken JSON body", async () => {
    const res = await request(app).post("/").set("Content-Type", "application/json").send("{oops");
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("The request body is not valid JSON.");
  });

  it("rejects a body that is too large", async () => {
    const res = await request(app)
      .post("/")
      .send({ text: "x".repeat(200_000) });
    expect(res.status).toBe(413);
  });

  it("uses the status of an AppError", async () => {
    const res = await request(appThatThrows(new AppError(403, "Not allowed."))).get("/");
    expect(res.status).toBe(403);
    expect(res.body.message).toBe("Not allowed.");
  });

  it("lists the fields that failed validation", async () => {
    const { error } = z.object({ email: z.email("Enter a valid email.") }).safeParse({ email: "x" });
    const res = await request(appThatThrows(error)).get("/");
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([{ field: "email", message: "Enter a valid email." }]);
  });

  it("answers 503 when the database connection drops", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new mongoose.mongo.MongoNetworkError("connect ECONNREFUSED 10.0.0.1:27017");
    const res = await request(appThatThrows(error)).get("/");
    expect(res.status).toBe(503);
    expect(res.body.message).toBe("The service is busy right now. Please try again in a minute.");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("MongoDB is not answering."));
  });

  it("answers 409 for a duplicate record", async () => {
    const error = new mongoose.mongo.MongoServerError({ message: "E11000 duplicate key", code: 11000 });
    const res = await request(appThatThrows(error)).get("/");
    expect(res.status).toBe(409);
  });

  it("hides the details of an unexpected error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await request(appThatThrows(new Error("password is hunter2"))).get("/");
    expect(res.status).toBe(500);
    expect(res.text).not.toContain("hunter2");
  });

  it("sends security headers and hides Express", async () => {
    const res = await request(app).get("/");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });
});
