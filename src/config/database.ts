import mongoose from "mongoose";
import { env } from "./env.js";

// Ignore query operators such as $gt that arrive inside user input.
mongoose.set("sanitizeFilter", true);
mongoose.set("strictQuery", true);

let connection: Promise<typeof mongoose> | null = null;

/**
 * Connects once and reuses that connection for every later request, because
 * Vercel keeps an instance alive between requests. A failed attempt is
 * forgotten, so the next call tries again.
 */
export function connectDatabase(): Promise<typeof mongoose> {
  connection ??= mongoose
    .connect(env.MONGODB_URI, {
      dbName: env.MONGODB_DB,
      serverSelectionTimeoutMS: 8000,
      maxPoolSize: 10,
      bufferCommands: false,
    })
    .catch((error: unknown) => {
      connection = null;
      throw error;
    });
  return connection;
}

/** Explains a failed connection in plain words. Never includes the connection string. */
export function explainConnectionError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);

  if (/bad auth|authentication failed/i.test(message)) {
    return "The database username or password in MONGODB_URI is wrong. Use the database user, not your Atlas login.";
  }
  if (/query(Srv|Txt) (ECONNREFUSED|ETIMEOUT|ESERVFAIL)/i.test(message)) {
    return "Your internet provider could not look up the cluster. In Atlas, open Connect > Drivers, turn off the SRV Connection String toggle and use that string.";
  }
  if (/ENOTFOUND|querySrv|EBADNAME/i.test(message)) {
    return "The cluster address in MONGODB_URI was not found. Copy the string again from Atlas and check your internet.";
  }
  if (/whitelist|access list|server selection|ECONNREFUSED|timed out/i.test(message)) {
    return "The cluster did not answer. In Atlas, check that your current IP address is allowed and the cluster is not paused.";
  }
  return "The connection failed for an unknown reason. Check MONGODB_URI in your .env file.";
}
