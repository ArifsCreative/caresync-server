import mongoose from "mongoose";

export const visitModes = ["in-person", "online"] as const;
export type VisitMode = (typeof visitModes)[number];

export interface Slot {
  doctor: mongoose.Types.ObjectId;
  /** Both are filled in from the doctor's own profile, never from the form. */
  doctorName: string;
  clinic: mongoose.Types.ObjectId;
  startsAt: Date;
  endsAt: Date;
  mode: VisitMode;
  /** In BDT. */
  fee: number;
  /** "held" keeps the slot for one patient while they pay. */
  status: "open" | "held" | "booked";
  /** After this moment a held slot is free again. */
  heldUntil?: Date;
  /** The booking that holds or has the slot. */
  appointment?: mongoose.Types.ObjectId;
  /** The start of every five minutes the slot covers. See the unique index below. */
  ticks: Date[];
}

/** Slots start and end on a multiple of this many minutes. */
export const TICK_MINUTES = 5;

export function listTicks(startsAt: Date, endsAt: Date): Date[] {
  const ticks = [];
  for (let time = startsAt.getTime(); time < endsAt.getTime(); time += TICK_MINUTES * 60_000) {
    ticks.push(new Date(time));
  }
  return ticks;
}

const slotSchema = new mongoose.Schema<Slot>(
  {
    doctor: { type: mongoose.Schema.Types.ObjectId, ref: "Doctor", required: true },
    doctorName: { type: String, required: true },
    clinic: { type: mongoose.Schema.Types.ObjectId, ref: "Clinic", required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    mode: { type: String, enum: visitModes, required: true },
    fee: { type: Number, required: true, min: 10, max: 500_000 },
    status: { type: String, enum: ["open", "held", "booked"], default: "open" },
    heldUntil: { type: Date },
    appointment: { type: mongoose.Schema.Types.ObjectId, ref: "Appointment" },
    ticks: { type: [Date], required: true },
  },
  { timestamps: true },
);

slotSchema.index({ doctor: 1, startsAt: 1 }, { unique: true });
// Two slots of one doctor can never share a tick, so MongoDB itself refuses an overlap,
// even when two requests arrive at the same moment.
slotSchema.index(
  { doctor: 1, ticks: 1 },
  { unique: true, partialFilterExpression: { ticks: { $exists: true } } },
);

/** A slot nobody has: open, or held by someone who did not pay in time. */
export function isFree({ status, heldUntil }: Pick<Slot, "status" | "heldUntil">, now = new Date()): boolean {
  return status === "open" || (status === "held" && heldUntil !== undefined && heldUntil <= now);
}

/** The same rule as isFree, for a database query. */
export function freeFilter(now = new Date()) {
  return {
    $or: [{ status: "open" as const }, { status: "held" as const, heldUntil: mongoose.trusted({ $lte: now }) }],
  };
}

export const SlotModel = mongoose.model<Slot>("Slot", slotSchema);
