import mongoose from "mongoose";
import { visitModes, type VisitMode } from "../slots/slot.model.js";

export const appointmentStatuses = ["pending", "confirmed", "in-progress", "completed", "cancelled"] as const;
export type AppointmentStatus = (typeof appointmentStatuses)[number];

export interface Medicine {
  name: string;
  /** How much and when, for example 1+0+1. */
  dose: string;
  duration: string;
  /** For example "after food". */
  instruction?: string;
}

/** What the doctor writes about a visit. Only this patient and this doctor can read it. */
export interface VisitRecord {
  diagnosis: string;
  medicines: Medicine[];
  advice?: string;
  notes?: string;
  issuedAt: Date;
}

export interface Appointment {
  patient: mongoose.Types.ObjectId;
  doctor: mongoose.Types.ObjectId;
  clinic: mongoose.Types.ObjectId;
  slot: mongoose.Types.ObjectId;
  /** Copied from the slot, so the record stays true if the doctor changes something later. */
  doctorName: string;
  startsAt: Date;
  endsAt: Date;
  mode: VisitMode;
  fee: number;
  symptoms: string;
  phone: string;
  /** Pending until it is paid. */
  status: AppointmentStatus;
  paymentStatus: "unpaid" | "paid";
  payment?: mongoose.Types.ObjectId;
  /** Set when the patient cancelled. Missing when the time to pay ran out. */
  cancelledBy?: "patient";
  attendance?: "arrived" | "missed";
  record?: VisitRecord;
  completedAt?: Date;
  createdAt: Date;
}

const id = (ref: string) => ({ type: mongoose.Schema.Types.ObjectId, ref, required: true });

const text = (maxlength: number, required = false) => ({ type: String, trim: true, maxlength, required });

const recordSchema = new mongoose.Schema<VisitRecord>(
  {
    diagnosis: text(300, true),
    medicines: [
      new mongoose.Schema<Medicine>(
        { name: text(80, true), dose: text(60, true), duration: text(40, true), instruction: text(120) },
        { _id: false },
      ),
    ],
    advice: text(1000),
    notes: text(3000),
    issuedAt: { type: Date, required: true },
  },
  { _id: false },
);

const appointmentSchema = new mongoose.Schema<Appointment>(
  {
    patient: id("User"),
    doctor: id("Doctor"),
    clinic: id("Clinic"),
    slot: id("Slot"),
    doctorName: { type: String, required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    mode: { type: String, enum: visitModes, required: true },
    fee: { type: Number, required: true },
    symptoms: { type: String, required: true, trim: true, maxlength: 1000 },
    phone: { type: String, required: true },
    status: { type: String, enum: appointmentStatuses, default: "pending" },
    paymentStatus: { type: String, enum: ["unpaid", "paid"], default: "unpaid" },
    payment: { type: mongoose.Schema.Types.ObjectId, ref: "Payment" },
    cancelledBy: { type: String, enum: ["patient"] },
    attendance: { type: String, enum: ["arrived", "missed"] },
    record: { type: recordSchema },
    completedAt: { type: Date },
  },
  { timestamps: true },
);

appointmentSchema.index({ patient: 1, startsAt: -1 });
appointmentSchema.index({ doctor: 1, startsAt: 1 });
// The last line of defence against a double booking: one slot can have only one paid appointment.
appointmentSchema.index({ slot: 1 }, { unique: true, partialFilterExpression: { paymentStatus: "paid" } });

export const AppointmentModel = mongoose.model<Appointment>("Appointment", appointmentSchema);
