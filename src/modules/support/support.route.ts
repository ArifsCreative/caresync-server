import { Router } from "express";
import { requireAuth } from "../../middleware/require-auth.js";
import { findSessionUser } from "../auth/auth.service.js";
import { SESSION_COOKIE } from "../auth/auth.tokens.js";
import { ticketSchema } from "./ticket.schema.js";
import { listOwnTickets, openTicket } from "./ticket.service.js";

export const supportRouter = Router();

/** Open to everyone. A suspended person can still write, because this is how they can ask why. */
supportRouter.post("/tickets", async (req, res) => {
  const user = await findSessionUser(req.cookies[SESSION_COOKIE]);
  const reference = await openTicket(ticketSchema.parse(req.body), user, req.ip ?? "unknown");
  res.status(201).json({ success: true, message: `We received your message. Your ticket is ${reference}.`, data: { reference } });
});

supportRouter.get("/tickets", requireAuth, async (req, res) => {
  res.json({ success: true, message: "OK", data: { tickets: await listOwnTickets(req.user!._id) } });
});
