import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { AppointmentModel } from "../appointments/appointment.model.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import type { UserDocument } from "../users/user.model.js";
import { ReviewModel, type Review } from "./review.model.js";
import type { ReviewInput } from "./review.schema.js";

function toPublicReview(review: Review & { _id: mongoose.Types.ObjectId }) {
  return {
    id: String(review._id),
    // First name and initial only: a review page should not publish a patient's full name.
    patient: shortName(review.patientName),
    rating: review.rating,
    comment: review.comment,
    date: review.createdAt.toISOString(),
  };
}

function shortName(name: string) {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0]}.` : first;
}

export async function listDoctorReviews(doctor: mongoose.Types.ObjectId) {
  const reviews = await ReviewModel.find({ doctor }).sort({ createdAt: -1 }).limit(10).lean();
  return reviews.map(toPublicReview);
}

/** Recent five-star reviews of doctors who are listed right now, one per doctor. */
export async function listFeaturedReviews(count = 6) {
  const reviews = await ReviewModel.find({ rating: 5 }).sort({ createdAt: -1 }).limit(100).lean();
  const doctors = await DoctorModel.find({ status: "approved" }).select("name slug").lean();
  const remaining = new Map(doctors.map((doctor) => [String(doctor._id), doctor]));

  const featured = [];
  for (const review of reviews) {
    const doctor = remaining.get(String(review.doctor));
    if (!doctor) continue;
    remaining.delete(String(review.doctor));
    featured.push({ ...toPublicReview(review), doctor: { name: doctor.name, slug: doctor.slug } });
    if (featured.length === count) break;
  }
  return featured;
}

/** Works out the doctor's score again from every review, so it can never drift away from them. */
export async function refreshRating(doctor: mongoose.Types.ObjectId): Promise<void> {
  const [score] = await ReviewModel.aggregate<{ average: number; count: number }>([
    { $match: { doctor } },
    { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } },
  ]);
  await DoctorModel.updateOne(
    { _id: doctor },
    { rating: Math.round((score?.average ?? 0) * 10) / 10, reviewCount: score?.count ?? 0 },
  );
}

/** Only a patient whose visit is completed can review it, and only once. */
export async function addReview(patient: UserDocument, appointmentId: string, input: ReviewInput): Promise<void> {
  const appointment = await AppointmentModel.findOne({ _id: appointmentId, patient: patient._id })
    .select("doctor status")
    .lean();
  if (!appointment) throw new AppError(404, "We could not find this visit.");
  if (appointment.status !== "completed") throw new AppError(409, "You can review a visit after it is completed.");

  await ReviewModel.init(); // the index that refuses a second review must exist first
  try {
    await ReviewModel.create({
      ...input,
      doctor: appointment.doctor,
      appointment: appointment._id,
      patientName: patient.name,
    });
  } catch (error) {
    const isDuplicate = error instanceof mongoose.mongo.MongoServerError && error.code === 11000;
    throw isDuplicate ? new AppError(409, "You have already reviewed this visit.") : error;
  }
  await refreshRating(appointment.doctor);
}
