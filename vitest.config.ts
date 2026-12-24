import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 15_000,
    env: {
      NODE_ENV: "test",
      CLIENT_ORIGIN: "http://localhost:3000",
      // Nothing listens on this port, so by default no test touches a real database.
      // Set TEST_MONGODB_URI to run the database tests as well. They use their own database.
      MONGODB_URI: process.env.TEST_MONGODB_URI ?? "mongodb://127.0.0.1:9/",
      MONGODB_DB: "caresync_test",
      JWT_SECRET: "only-for-tests-only-for-tests-only-for-tests",
      GOOGLE_CLIENT_ID: "test-client",
      GOOGLE_CLIENT_SECRET: "test-secret",
      IMGBB_API_KEY: "test-imgbb-key",
      GEMINI_API_KEY: "test-gemini-key",
      SSLCOMMERZ_STORE_ID: "test-store",
      SSLCOMMERZ_STORE_PASSWORD: "test-store-password",
    },
  },
});
