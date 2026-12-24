import mongoose from "mongoose";
import { clearRateLimit, consumeRateLimit } from "../../middleware/rate-limit.js";
import { AppError } from "../../utils/app-error.js";
import { hashPassword, verifyPassword } from "../../utils/password.js";
import { type User, type UserDocument, UserModel } from "../users/user.model.js";
import type { LoginInput, RegisterInput } from "./auth.schema.js";
import { readToken } from "./auth.tokens.js";

const EMAIL_TAKEN = "An account with this email already exists. Try logging in.";

/** The unique index has the final say, so two sign-ups at the same moment cannot both win. */
export async function createUser(data: Partial<User>): Promise<UserDocument> {
  try {
    await UserModel.init(); // the unique indexes must exist before the first account does
    return await UserModel.create(data);
  } catch (error) {
    if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
      throw new AppError(409, EMAIL_TAKEN);
    }
    throw error;
  }
}

export async function registerUser(input: RegisterInput, ip: string): Promise<UserDocument> {
  await consumeRateLimit({ key: `register:${ip}`, max: 20, windowMinutes: 60 });
  if (await UserModel.exists({ email: input.email })) throw new AppError(409, EMAIL_TAKEN);

  const { password, ...profile } = input;
  return createUser({ ...profile, passwordHash: await hashPassword(password) });
}

let decoyHash: Promise<string> | undefined;

export async function loginUser({ email, password }: LoginInput, ip: string): Promise<UserDocument> {
  const fromThisAddress = { key: `login:${email}:${ip}`, max: 10, windowMinutes: 15 };
  await consumeRateLimit(fromThisAddress);
  await consumeRateLimit({ key: `login:${email}`, max: 50, windowMinutes: 15 });

  const user = await UserModel.findOne({ email }).select("+passwordHash");
  // Always check a hash, so the response time does not reveal which emails have accounts.
  decoyHash ??= hashPassword("decoy");
  const matches = await verifyPassword(password, user?.passwordHash ?? (await decoyHash));
  if (!user?.passwordHash || !matches) throw new AppError(401, "The email or password is wrong.");

  assertActive(user);
  await clearRateLimit(fromThisAddress);
  return user;
}

export function assertActive(user: UserDocument) {
  if (user.status !== "active") {
    throw new AppError(403, "This account is suspended. Please contact support.");
  }
}

/** Reads the account fresh each time, so a role change or suspension applies at once. */
export async function findSessionUser(token: unknown): Promise<UserDocument | null> {
  const claims = await readToken("session", token);
  if (!claims || !mongoose.isValidObjectId(claims.sub)) return null;
  const user = await UserModel.findById(claims.sub);
  // A token stores its time in whole seconds.
  const validFrom = Math.floor((user?.sessionsValidFrom?.getTime() ?? 0) / 1000);
  return Number(claims.iat) >= validFrom ? user : null;
}
