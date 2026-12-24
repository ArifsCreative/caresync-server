import type mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { escapeRegex } from "../../utils/escape-regex.js";
import { type Ticket, TicketModel } from "../support/ticket.model.js";
import type { TicketUpdate } from "../support/ticket.schema.js";
import { PAGE_SIZE, type TicketListInput } from "./admin.schema.js";

export async function listTickets({ q, status, page }: TicketListInput) {
  const filter: mongoose.QueryFilter<Ticket> = {};
  if (status) filter.status = status;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ reference: pattern }, { name: pattern }, { email: pattern }, { subject: pattern }];
  }
  const [tickets, total] = await Promise.all([
    TicketModel.find(filter)
      // People who still wait are seen in the order they wrote.
      .sort({ createdAt: status === "open" ? 1 : -1, _id: 1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean(),
    TicketModel.countDocuments(filter),
  ]);
  return {
    tickets: tickets.map((ticket) => ({
      id: String(ticket._id),
      reference: ticket.reference,
      name: ticket.name,
      email: ticket.email,
      /** Only people with an account can read a reply on the site. */
      hasAccount: ticket.user !== undefined,
      subject: ticket.subject,
      message: ticket.message,
      status: ticket.status,
      reply: ticket.reply ?? null,
      repliedAt: ticket.repliedAt ?? null,
      createdAt: ticket.createdAt,
    })),
    total,
    page,
    pages: Math.ceil(total / PAGE_SIZE),
  };
}

export async function updateTicket(ticketId: string, update: TicketUpdate): Promise<string> {
  const change: Partial<Ticket> =
    update.action === "reply"
      ? { status: "answered", reply: update.reply, repliedAt: new Date() }
      : { status: update.action === "close" ? "closed" : "open" };
  const { matchedCount } = await TicketModel.updateOne({ _id: ticketId }, change, { runValidators: true });
  if (matchedCount === 0) throw new AppError(404, "We could not find this ticket.");
  return { reply: "Your reply is saved.", close: "Ticket closed.", reopen: "Ticket is open again." }[update.action];
}
