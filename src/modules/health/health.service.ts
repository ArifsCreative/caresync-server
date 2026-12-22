import mongoose from "mongoose";
import { connectDatabase } from "../../config/database.js";

/** Asks the database for a real reply instead of trusting the last known state. */
export async function isDatabaseReachable(): Promise<boolean> {
  try {
    await connectDatabase();
    await mongoose.connection.db?.admin().ping();
    return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
  } catch {
    return false;
  }
}
