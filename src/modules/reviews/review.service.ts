import type mongoose from "mongoose";
import { DoctorModel } from "../doctors/doctor.model.js";
import { ReviewModel, type Review } from "./review.model.js";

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
