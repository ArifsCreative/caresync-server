import mongoose from "mongoose";
import { z } from "zod";
import { connectDatabase, explainConnectionError } from "../config/database.js";
import { emailSchema, passwordSchema } from "../modules/auth/auth.schema.js";
import { UserModel } from "../modules/users/user.model.js";
import { hashPassword } from "../utils/password.js";

/**
 * Creates the admin account, or resets its password, role and status. Safe to run again.
 * Whoever used this email before loses access: a linked Google account is removed and open logins end.
 */
async function seedAdmin() {
  const settings = z.object({ ADMIN_EMAIL: emailSchema, ADMIN_PASSWORD: passwordSchema }).safeParse(process.env);
  if (!settings.success) {
    throw new Error("ADMIN_EMAIL or ADMIN_PASSWORD is missing or too weak. Run: npm run env:update");
  }
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = settings.data;

  try {
    await connectDatabase();
  } catch (error) {
    throw new Error(`MongoDB is not connected. ${explainConnectionError(error)}`, { cause: error });
  }

  await UserModel.init();
  await UserModel.updateMany({ owner: true }, { owner: false });
  await UserModel.updateOne(
    { email },
    {
      $set: {
        name: "CareSync Admin",
        owner: true,
        role: "admin",
        status: "active",
        passwordHash: await hashPassword(password),
        sessionsValidFrom: new Date(),
      },
      $unset: { googleId: 1 },
    },
    { upsert: true, runValidators: true },
  );
  console.log(`Admin account ready: ${email}`);
}

try {
  await seedAdmin();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
