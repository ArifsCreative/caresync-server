import mongoose from "mongoose";

export interface Department {
  slug: string;
  name: string;
  /** What a doctor in this department is called, for example Cardiologist. */
  specialist: string;
  description: string;
  /** Conditions in everyday words, so patients can search without knowing the medical name. */
  conditions: string[];
  order: number;
}

const departmentSchema = new mongoose.Schema<Department>({
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  name: { type: String, required: true, unique: true, trim: true, maxlength: 60 },
  specialist: { type: String, required: true, trim: true, maxlength: 60 },
  description: { type: String, required: true, trim: true, maxlength: 300 },
  conditions: { type: [String], default: [] },
  order: { type: Number, default: 0 },
});

export const DepartmentModel = mongoose.model<Department>("Department", departmentSchema);
