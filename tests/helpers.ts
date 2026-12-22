import mongoose from "mongoose";
import { afterAll, beforeAll, describe } from "vitest";
import { connectDatabase } from "../src/config/database.js";

/** Runs only when TEST_MONGODB_URI is set. Always uses the caresync_test database and empties it first. */
export function describeWithDatabase(name: string, tests: () => void) {
  describe.skipIf(!process.env.TEST_MONGODB_URI)(name, () => {
    beforeAll(async () => {
      await connectDatabase();
      if (mongoose.connection.name !== "caresync_test") throw new Error("Refusing to empty a real database.");
      await Promise.all(mongoose.modelNames().map((model) => mongoose.model(model).deleteMany({})));
    });
    afterAll(() => mongoose.connection.close());
    tests();
  });
}
