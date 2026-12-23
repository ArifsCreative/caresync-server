import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { type Clinic, ClinicModel } from "../clinics/clinic.model.js";
import { type Department, DepartmentModel } from "../departments/department.model.js";
import { type Doctor, DoctorModel } from "../doctors/doctor.model.js";
import { hasLicence } from "../licences/licence.service.js";
import type { UserDocument } from "../users/user.model.js";
import type { ApplicationInput } from "./application.schema.js";

function toDoctorName(name: string) {
  return /^(dr|prof)\b/i.test(name) ? name : `Dr. ${name}`;
}

async function createSlug(name: string) {
  const base =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "doctor";
  // The random ending appears only when somebody else already has this name.
  return (await DoctorModel.exists({ slug: base })) ? `${base}-${randomBytes(3).toString("hex")}` : base;
}

/** The doctor's own view of their profile, or null before they apply. */
export async function getApplication(user: UserDocument) {
  const doctor = await DoctorModel.findOne({ user: user._id })
    .populate("department clinic")
    .lean<(Omit<Doctor, "department" | "clinic"> & { department: Department; clinic: Clinic }) | null>();
  if (!doctor) return null;

  return {
    status: doctor.status,
    verified: doctor.verified,
    rejectionReason: doctor.rejectionReason ?? null,
    submittedAt: doctor.submittedAt ?? doctor.createdAt,
    slug: doctor.slug,
    name: doctor.name,
    department: { slug: doctor.department.slug, name: doctor.department.name },
    clinic: { slug: doctor.clinic.slug, name: doctor.clinic.name },
    qualifications: doctor.qualifications,
    registrationNumber: doctor.registrationNumber,
    experienceYears: doctor.experienceYears,
    fee: doctor.fee,
    bio: doctor.bio,
    languages: doctor.languages,
    conditions: doctor.conditions,
  };
}

/** Saves a first application, or a new try after a rejection. An admin must approve it before patients see it. */
export async function submitApplication(user: UserDocument, input: ApplicationInput): Promise<void> {
  const [department, clinic, licence, current] = await Promise.all([
    DepartmentModel.findOne({ slug: input.department }).lean(),
    ClinicModel.findOne({ slug: input.clinic }).lean(),
    hasLicence(user._id),
    DoctorModel.findOne({ user: user._id }).select("status").lean(),
  ]);
  if (current && current.status !== "rejected") throw new AppError(409, "You have already applied.");
  if (!department) throw new AppError(400, "Choose a department from the list.");
  if (!clinic) throw new AppError(400, "Choose a clinic from the list.");
  if (input.conditions.some((condition) => !department.conditions.includes(condition))) {
    throw new AppError(400, `Choose conditions that belong to ${department.name}.`);
  }
  if (!licence) throw new AppError(400, "Add an image of your licence.");

  const name = toDoctorName(user.name);
  const fields = {
    ...input,
    name,
    avatarUrl: user.avatarUrl,
    department: department._id,
    clinic: clinic._id,
    city: clinic.city,
    submittedAt: new Date(),
  };

  try {
    if (current) {
      const { matchedCount } = await DoctorModel.updateOne(
        { user: user._id, status: "rejected" },
        { $set: { ...fields, status: "pending", verified: false }, $unset: { rejectionReason: 1 } },
        { runValidators: true },
      );
      if (matchedCount === 0) throw new AppError(409, "You have already applied.");
    } else {
      await DoctorModel.init(); // the unique indexes must exist before the first profile does
      await DoctorModel.create({ ...fields, user: user._id, slug: await createSlug(name), status: "pending" });
    }
  } catch (error) {
    if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
      const usedNumber = "registrationNumber" in ((error.keyPattern as object | undefined) ?? {});
      throw new AppError(
        409,
        usedNumber ? "Another profile already uses this registration number." : "You have already applied.",
      );
    }
    throw error;
  }
}
