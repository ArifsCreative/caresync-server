import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    testTimeout: 15_000,
    env: {
      NODE_ENV: "test",
      CLIENT_ORIGIN: "http://localhost:3000",
      // Nothing listens on this port, so tests can never touch a real database.
      MONGODB_URI: "mongodb://127.0.0.1:9/",
    },
  },
});
