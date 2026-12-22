import mongoose from "mongoose";
import { AppError } from "../utils/app-error.js";

interface RateLimit {
  _id: string;
  count: number;
  expiresAt: Date;
}

// Kept in MongoDB because Vercel can run several copies of this server that share no memory.
const rateLimitSchema = new mongoose.Schema<RateLimit>({
  _id: { type: String, required: true },
  count: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true, expires: 0 },
});

const RateLimitModel = mongoose.model<RateLimit>("RateLimit", rateLimitSchema, "rate_limits");

interface Limit {
  key: string;
  max: number;
  windowMinutes: number;
}

function documentId({ key, windowMinutes }: Limit, now: number) {
  return `${key}:${Math.floor(now / (windowMinutes * 60_000))}`;
}

/** Counts one attempt and throws 429 when there have been too many in this time window. */
export async function consumeRateLimit(limit: Limit): Promise<void> {
  const now = Date.now();
  const windowMs = limit.windowMinutes * 60_000;
  const filter = { _id: documentId(limit, now) };
  const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(now + windowMs) } };
  const options = { upsert: true, returnDocument: "after" } as const;

  const record = await RateLimitModel.findOneAndUpdate(filter, update, options).catch((error: unknown) => {
    // Two first attempts at the same moment: one insert wins, so the other one just counts.
    if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
      return RateLimitModel.findOneAndUpdate(filter, update, options);
    }
    throw error;
  });

  if (record && record.count > limit.max) {
    const minutes = Math.ceil((windowMs - (now % windowMs)) / 60_000);
    throw new AppError(
      429,
      `Too many attempts. Please try again in ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`,
    );
  }
}

export async function clearRateLimit(limit: Limit): Promise<void> {
  await RateLimitModel.deleteOne({ _id: documentId(limit, Date.now()) });
}
