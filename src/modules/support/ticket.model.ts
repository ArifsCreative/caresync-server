import mongoose from "mongoose";

export const ticketStatuses = ["open", "answered", "closed"] as const;
export type TicketStatus = (typeof ticketStatuses)[number];

export interface Ticket {
  /** Short enough to read out on the phone, for example CS-7K2M9QXB. */
  reference: string;
  /** Missing when a visitor without an account wrote. */
  user?: mongoose.Types.ObjectId;
  name: string;
  email: string;
  subject: string;
  message: string;
  status: TicketStatus;
  reply?: string;
  repliedAt?: Date;
  createdAt: Date;
}

const ticketSchema = new mongoose.Schema<Ticket>(
  {
    reference: { type: String, required: true, unique: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true },
    subject: { type: String, required: true, trim: true, maxlength: 120 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    status: { type: String, enum: ticketStatuses, default: "open" },
    reply: { type: String, trim: true, maxlength: 2000 },
    repliedAt: { type: Date },
  },
  { timestamps: true },
);

ticketSchema.index({ status: 1, createdAt: 1 });

export const TicketModel = mongoose.model<Ticket>("Ticket", ticketSchema);
