import mongoose from "mongoose";

export const visitModes = ["in-person", "online"] as const;
export type VisitMode = (typeof visitModes)[number];

export interface Slot {
  doctor: mongoose.Types.ObjectId;
  startsAt: Date;
  endsAt: Date;
  mode: VisitMode;
  /** In BDT. */
  fee: number;
  status: "open" | "booked";
}

const slotSchema = new mongoose.Schema<Slot>(
  {
    doctor: { type: mongoose.Schema.Types.ObjectId, ref: "Doctor", required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    mode: { type: String, enum: visitModes, required: true },
    fee: { type: Number, required: true, min: 10, max: 500_000 },
    status: { type: String, enum: ["open", "booked"], default: "open" },
  },
  { timestamps: true },
);

// A doctor cannot start two slots at the same moment, even if two requests arrive together.
slotSchema.index({ doctor: 1, startsAt: 1 }, { unique: true });

export const SlotModel = mongoose.model<Slot>("Slot", slotSchema);
