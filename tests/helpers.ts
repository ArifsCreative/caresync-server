import mongoose from "mongoose";
import { afterAll, beforeAll, describe } from "vitest";
import { connectDatabase } from "../src/config/database.js";
import { signToken } from "../src/modules/auth/auth.tokens.js";
import { UserModel, type UserRole } from "../src/modules/users/user.model.js";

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

/** Creates an account and returns the cookie of someone who is logged in to it. */
export async function loginAs(role: UserRole, name = `Test ${role}`) {
  const email = `${name.toLowerCase().replace(/[^a-z]+/g, ".")}@example.com`;
  const user = await UserModel.create({ name, email, role });
  return `caresync_session=${await signToken("session", { sub: user.id }, 600)}`;
}
