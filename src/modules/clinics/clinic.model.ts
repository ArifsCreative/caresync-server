import mongoose from "mongoose";

export interface Clinic {
  slug: string;
  name: string;
  city: string;
  address: string;
  description: string;
}

const clinicSchema = new mongoose.Schema<Clinic>({
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  city: { type: String, required: true, trim: true, index: true },
  address: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, required: true, trim: true, maxlength: 300 },
});

export const ClinicModel = mongoose.model<Clinic>("Clinic", clinicSchema);
