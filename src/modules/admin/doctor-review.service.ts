import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import type { Clinic } from "../clinics/clinic.model.js";
import type { Department } from "../departments/department.model.js";
import { type Doctor, DoctorModel } from "../doctors/doctor.model.js";
import { hasLicence } from "../licences/licence.service.js";
import { type User, UserModel } from "../users/user.model.js";
import type { DecisionInput, DoctorListInput } from "./doctor-review.schema.js";
import { syncListing } from "./user-admin.service.js";

type Id = mongoose.Types.ObjectId;
type ReviewedDoctor = Omit<Doctor, "department" | "clinic" | "user"> & {
  _id: Id;
  department: Department;
  clinic: Clinic;
  user: (Pick<User, "email" | "role" | "status"> & { _id: Id }) | null;
};

const PAGE_SIZE = 10;

function toDoctorId(id: string): Id {
  if (!mongoose.isValidObjectId(id)) throw new AppError(404, "We could not find this doctor.");
  return new mongoose.Types.ObjectId(id);
}

function toRow(doctor: ReviewedDoctor) {
  return {
    id: String(doctor._id),
    slug: doctor.slug,
    name: doctor.name,
    email: doctor.user?.email ?? null,
    department: doctor.department.name,
    clinic: doctor.clinic.name,
    city: doctor.city,
    registrationNumber: doctor.registrationNumber,
    status: doctor.status,
    verified: doctor.verified,
    submittedAt: doctor.submittedAt ?? doctor.createdAt,
  };
}

export async function countDoctorsByStatus(): Promise<Record<Doctor["status"], number>> {
  const rows = await DoctorModel.aggregate<{ _id: Doctor["status"]; count: number }>([
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);
  const counts = { pending: 0, approved: 0, rejected: 0, suspended: 0 };
  for (const row of rows) counts[row._id] = row.count;
  return counts;
}

export async function listDoctors({ status, page }: DoctorListInput) {
  const [doctors, counts] = await Promise.all([
    DoctorModel.find({ status })
      // People who are waiting are seen in the order they applied.
      .sort({ submittedAt: status === "pending" ? 1 : -1, _id: 1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate("department clinic")
      .populate("user", "email")
      .lean<ReviewedDoctor[]>(),
    countDoctorsByStatus(),
  ]);
  return { doctors: doctors.map(toRow), counts, page, pages: Math.ceil(counts[status] / PAGE_SIZE) };
}

export async function getDoctorForReview(id: string) {
  const doctor = await DoctorModel.findById(toDoctorId(id))
    .populate("department clinic")
    .populate("user", "email role status")
    .lean<ReviewedDoctor>();
  if (!doctor) throw new AppError(404, "We could not find this doctor.");
  return {
    ...toRow(doctor),
    qualifications: doctor.qualifications,
    experienceYears: doctor.experienceYears,
    fee: doctor.fee,
    languages: doctor.languages,
    conditions: doctor.conditions,
    bio: doctor.bio,
    rejectionReason: doctor.rejectionReason ?? null,
    account: doctor.user && { id: String(doctor.user._id), role: doctor.user.role, status: doctor.user.status },
    hasLicence: doctor.user ? await hasLicence(doctor.user._id) : false,
  };
}

export async function findDoctorAccount(id: string): Promise<Id> {
  const doctor = await DoctorModel.findById(toDoctorId(id)).select("user").lean();
  if (!doctor) throw new AppError(404, "We could not find this doctor.");
  return doctor.user;
}

/** Approving lists the doctor and adds the verified badge. Rejecting hides the doctor and removes it. */
export async function decide(id: string, input: DecisionInput): Promise<string> {
  const _id = toDoctorId(id);
  if (input.decision === "approve") {
    const user = await findDoctorAccount(id);
    if (!(await UserModel.exists({ _id: user, role: "operator", status: "active" }))) {
      throw new AppError(409, "This account is suspended or is no longer a doctor's. Change that under Users first.");
    }
  }
  const status = input.decision === "approve" ? "approved" : "rejected";
  const update =
    input.decision === "approve"
      ? { $set: { status, verified: true }, $unset: { rejectionReason: 1 } }
      : { $set: { status, verified: false, rejectionReason: input.reason } };

  // The time of the application is part of the filter, so nobody approves a version they have not seen.
  const doctor = await DoctorModel.findOneAndUpdate(
    {
      _id,
      status: mongoose.trusted({ $ne: status }),
      $or: [
        { submittedAt: input.submittedAt },
        { submittedAt: mongoose.trusted({ $exists: false }), createdAt: input.submittedAt },
      ],
    },
    update,
    { returnDocument: "after", runValidators: true },
  );
  if (!doctor) {
    if (!(await DoctorModel.exists({ _id }))) throw new AppError(404, "We could not find this doctor.");
    throw new AppError(409, "This application has changed. Reload the page and check it again.");
  }
  // Covers an account that was suspended at this very moment.
  await syncListing(doctor.user);
  return `${doctor.name} is ${status}.`;
}

export async function setVerified(id: string, verified: boolean): Promise<string> {
  const doctor = await DoctorModel.findOneAndUpdate({ _id: toDoctorId(id), status: "approved" }, { verified });
  if (!doctor) throw new AppError(404, "Only an approved doctor can have the verified badge.");
  return verified ? `${doctor.name} has the verified badge.` : `${doctor.name} no longer has the verified badge.`;
}
