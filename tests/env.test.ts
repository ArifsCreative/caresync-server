import { describe, expect, it } from "vitest";
import { parseEnv } from "../src/config/env.js";

const valid = {
  CLIENT_ORIGIN: "http://localhost:3000",
  MONGODB_URI: "mongodb+srv://user:secret-pass@cluster0.example.mongodb.net/",
  JWT_SECRET: "x".repeat(32),
};

describe("parseEnv", () => {
  it("accepts valid settings and fills in defaults", () => {
    expect(parseEnv(valid)).toMatchObject({ PORT: 5000, MONGODB_DB: "caresync", NODE_ENV: "development" });
  });

  it("names every missing setting", () => {
    expect(() => parseEnv({})).toThrow(/CLIENT_ORIGIN[\s\S]*MONGODB_URI[\s\S]*JWT_SECRET/);
  });

  it("catches a password placeholder that was not replaced", () => {
    const MONGODB_URI = "mongodb+srv://user:<db_password>@cluster0.example.mongodb.net/";
    expect(() => parseEnv({ ...valid, MONGODB_URI })).toThrow(/Replace <db_password>/);
  });

  it("never prints the value of a wrong setting", () => {
    const MONGODB_URI = "https://user:secret-pass@example.com";
    let message = "";
    try {
      parseEnv({ ...valid, MONGODB_URI });
    } catch (error) {
      message = String(error);
    }
    expect(message).toContain("MONGODB_URI");
    expect(message).not.toContain("secret-pass");
  });
});
