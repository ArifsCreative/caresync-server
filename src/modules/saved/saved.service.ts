import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import { getDoctorCards } from "../doctors/doctor.service.js";
import { UserModel } from "../users/user.model.js";

type Id = mongoose.Types.ObjectId;

export const MAX_SAVED = 50;

async function getSavedIds(patient: Id): Promise<Id[]> {
  const user = await UserModel.findById(patient).select("savedDoctors").lean();
  return user?.savedDoctors ?? [];
}

/** The newest one comes first. */
export async function listSavedDoctors(patient: Id) {
  return getDoctorCards((await getSavedIds(patient)).reverse());
}

/** Just enough for the website to mark the saved doctors in a list. */
export async function listSavedSlugs(patient: Id): Promise<string[]> {
  const ids = await getSavedIds(patient);
  const doctors = await DoctorModel.find({ _id: mongoose.trusted({ $in: ids }), status: "approved" })
    .select("slug")
    .lean();
  return doctors.map(({ slug }) => slug);
}

export async function saveDoctor(patient: Id, slug: string): Promise<void> {
  const doctor = await DoctorModel.exists({ slug, status: "approved" });
  if (!doctor) throw new AppError(404, "We could not find this doctor.");

  // The limit is part of the same update, so many requests at once cannot get past it.
  const saved = await UserModel.updateOne(
    { _id: patient, [`savedDoctors.${MAX_SAVED - 1}`]: mongoose.trusted({ $exists: false }) },
    { $addToSet: { savedDoctors: doctor._id } },
  );
  if (saved.matchedCount > 0) return;
  if ((await getSavedIds(patient)).some((id) => id.equals(doctor._id))) return;
  throw new AppError(409, `You can save up to ${MAX_SAVED} doctors. Remove one first.`);
}

/** Also works for a doctor who has left the site. Removing twice does no harm. */
export async function removeSavedDoctor(patient: Id, slug: string): Promise<void> {
  const doctor = await DoctorModel.exists({ slug });
  if (doctor) await UserModel.updateOne({ _id: patient }, { $pull: { savedDoctors: doctor._id } });
}
