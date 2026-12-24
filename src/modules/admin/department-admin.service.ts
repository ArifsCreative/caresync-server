import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { DepartmentModel } from "../departments/department.model.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import type { DepartmentInput } from "./admin.schema.js";

const NOT_FOUND = "We could not find this department.";

function rethrow(error: unknown): never {
  const isDuplicate = error instanceof mongoose.mongo.MongoServerError && error.code === 11000;
  throw isDuplicate ? new AppError(409, "A department with this name already exists.") : error;
}

export async function addDepartment(input: DepartmentInput): Promise<string> {
  const slug = input.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  // The slug becomes part of web addresses and is what the AI assistant chooses from.
  if (!slug || slug === "none") throw new AppError(400, "Use English letters in the name.");
  const last = await DepartmentModel.findOne().sort({ order: -1 }).select("order").lean();
  try {
    await DepartmentModel.init(); // the unique indexes must exist first
    await DepartmentModel.create({ ...input, slug, order: (last?.order ?? -1) + 1 });
  } catch (error) {
    rethrow(error);
  }
  return `${input.name} is added.`;
}

/** The slug stays as it is, so links to the department keep working. */
export async function editDepartment(slug: string, input: DepartmentInput): Promise<string> {
  try {
    const { matchedCount } = await DepartmentModel.updateOne({ slug }, { $set: input }, { runValidators: true });
    if (matchedCount === 0) throw new AppError(404, NOT_FOUND);
  } catch (error) {
    rethrow(error);
  }
  return `${input.name} is saved.`;
}

export async function removeDepartment(slug: string): Promise<string> {
  const department = await DepartmentModel.findOne({ slug }).lean();
  if (!department) throw new AppError(404, NOT_FOUND);
  const doctors = await DoctorModel.countDocuments({ department: department._id });
  if (doctors > 0) {
    throw new AppError(409, `Doctors still belong to ${department.name} (${doctors}), so it cannot be removed.`);
  }
  await DepartmentModel.deleteOne({ _id: department._id });
  return `${department.name} is removed.`;
}
