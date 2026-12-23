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
  status: "open" | "booked";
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
    status: { type: String, enum: ["open", "booked"], default: "open" },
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

export const SlotModel = mongoose.model<Slot>("Slot", slotSchema);
