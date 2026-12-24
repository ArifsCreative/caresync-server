import mongoose from "mongoose";
import { visitModes, type VisitMode } from "../slots/slot.model.js";

export const doctorStatuses = ["pending", "approved", "rejected", "suspended"] as const;
export type DoctorStatus = (typeof doctorStatuses)[number];

export interface Doctor {
  /** The account that manages this profile. Never sent to the browser. */
  user: mongoose.Types.ObjectId;
  slug: string;
  name: string;
  avatarUrl?: string;
  department: mongoose.Types.ObjectId;
  clinic: mongoose.Types.ObjectId;
  /** Copied from the clinic, so a search can filter by it in one query. */
  city: string;
  qualifications: string;
  registrationNumber: string;
  experienceYears: number;
  languages: string[];
  bio: string;
  conditions: string[];
  modes: VisitMode[];
  /** The usual fee in BDT. Each slot also stores its own. */
  fee: number;
  rating: number;
  reviewCount: number;
  /** Only approved doctors are public. "suspended" is an approved doctor whose account cannot be used. */
  status: DoctorStatus;
  verified: boolean;
  /** Why an admin said no. Shown to the doctor only. */
  rejectionReason?: string;
  /** Missing on the first demo doctors, which were saved before applications existed. */
  submittedAt?: Date;
  createdAt: Date;
}

const doctorSchema = new mongoose.Schema<Doctor>(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    avatarUrl: { type: String },
    department: { type: mongoose.Schema.Types.ObjectId, ref: "Department", required: true },
    clinic: { type: mongoose.Schema.Types.ObjectId, ref: "Clinic", required: true },
    city: { type: String, required: true, trim: true },
    qualifications: { type: String, required: true, trim: true, maxlength: 160 },
    registrationNumber: { type: String, required: true, unique: true, trim: true, maxlength: 40 },
    experienceYears: { type: Number, required: true, min: 0, max: 70 },
    languages: { type: [String], default: [] },
    bio: { type: String, required: true, trim: true, maxlength: 1200 },
    conditions: { type: [String], default: [] },
    modes: { type: [String], enum: visitModes, default: [] },
    fee: { type: Number, required: true, min: 10, max: 500_000 },
    rating: { type: Number, default: 0, min: 0, max: 5 },
    reviewCount: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: doctorStatuses, default: "pending" },
    verified: { type: Boolean, default: false },
    rejectionReason: { type: String, trim: true, maxlength: 500 },
    submittedAt: { type: Date, default: Date.now },
  },
  { timestamps: true },
);

doctorSchema.index({ status: 1, department: 1, city: 1, fee: 1 });
doctorSchema.index({ status: 1, submittedAt: 1 });
doctorSchema.index({ status: 1, rating: -1, reviewCount: -1 });

export const DoctorModel = mongoose.model<Doctor>("Doctor", doctorSchema);
