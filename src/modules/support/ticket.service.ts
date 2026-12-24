import { randomInt } from "node:crypto";
import type mongoose from "mongoose";
import { consumeRateLimit } from "../../middleware/rate-limit.js";
import type { UserDocument } from "../users/user.model.js";
import { TicketModel } from "./ticket.model.js";
import type { TicketInput } from "./ticket.schema.js";

/** Without 0, O, 1 and I, which people mix up. */
const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const createReference = () => `CS-${Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`;

/** Saves a message from the contact form and returns its reference. */
export async function openTicket(input: TicketInput, user: UserDocument | null, ip: string): Promise<string> {
  await consumeRateLimit({ key: `ticket:${user?.id ?? ip}`, max: 5, windowMinutes: 60 });
  // For all visitors together, so a spam program cannot fill the database.
  await consumeRateLimit({ key: "ticket-all", max: 200, windowMinutes: 24 * 60 });

  const { website, subject, message } = input;
  const reference = createReference();
  if (website) return reference; // looks like a success, so the program does not try another way

  await TicketModel.create({
    reference,
    subject,
    message,
    // A logged-in person writes under their own account, whatever the form says.
    ...(user
      ? { user: user._id, name: user.name, email: user.email }
      : { name: input.name, email: input.email }),
  });
  return reference;
}

export async function listOwnTickets(user: mongoose.Types.ObjectId) {
  const tickets = await TicketModel.find({ user }).sort({ createdAt: -1 }).limit(20).lean();
  return tickets.map(({ reference, subject, message, status, reply, createdAt }) => ({
    reference,
    subject,
    message,
    status,
    reply: reply ?? null,
    createdAt,
  }));
}
