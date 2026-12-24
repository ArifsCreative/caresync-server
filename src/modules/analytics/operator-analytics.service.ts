import type mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { fillMonths, monthOf, startOfLastMonths } from "../../utils/months.js";
import { AppointmentModel } from "../appointments/appointment.model.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import { ReviewModel } from "../reviews/review.model.js";
import { listDoctorReviews } from "../reviews/review.service.js";

type Id = mongoose.Types.ObjectId;

const MONTHS = 6;

interface Totals {
  appointments: number;
  revenue: number;
  completed: number;
  upcoming: number;
  missed: number;
  online: number;
}
interface Month {
  month: string;
  appointments: number;
  revenue: number;
}
interface Feedback {
  average: number;
  count: number;
  /** How many reviews gave one star, two stars and so on. */
  stars: number[];
}

const countWhen = (condition: object) => ({ $sum: { $cond: [condition, 1, 0] } });

/** Every figure is about paid visits only. A visit belongs to the month in which it takes place. */
async function summariseVisits(doctor: Id): Promise<{ totals: Totals; months: Month[] }> {
  const [result] = await AppointmentModel.aggregate<{ totals: Totals[]; months: Month[] }>([
    { $match: { doctor, paymentStatus: "paid" } },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: "$doctor",
              appointments: { $sum: 1 },
              revenue: { $sum: "$fee" },
              completed: countWhen({ $eq: ["$status", "completed"] }),
              upcoming: countWhen({ $and: [{ $eq: ["$status", "confirmed"] }, { $gt: ["$startsAt", "$$NOW"] }] }),
              missed: countWhen({ $eq: ["$attendance", "missed"] }),
              online: countWhen({ $eq: ["$mode", "online"] }),
            },
          },
          { $project: { _id: 0 } },
        ],
        months: [
          { $match: { startsAt: { $gte: startOfLastMonths(MONTHS) } } },
          { $group: { _id: monthOf("startsAt"), appointments: { $sum: 1 }, revenue: { $sum: "$fee" } } },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, month: "$_id", appointments: 1, revenue: 1 } },
        ],
      },
    },
  ]);
  return {
    totals: result?.totals[0] ?? { appointments: 0, revenue: 0, completed: 0, upcoming: 0, missed: 0, online: 0 },
    months: fillMonths(result?.months ?? [], MONTHS, { appointments: 0, revenue: 0 }),
  };
}

async function summariseFeedback(doctor: Id): Promise<Feedback> {
  const [feedback] = await ReviewModel.aggregate<Feedback>([
    { $match: { doctor } },
    {
      $group: {
        _id: "$doctor",
        average: { $avg: "$rating" },
        count: { $sum: 1 },
        ...Object.fromEntries([1, 2, 3, 4, 5].map((star) => [`star${star}`, countWhen({ $eq: ["$rating", star] })])),
      },
    },
    {
      $project: {
        _id: 0,
        average: { $round: ["$average", 1] },
        count: 1,
        stars: ["$star1", "$star2", "$star3", "$star4", "$star5"],
      },
    },
  ]);
  return feedback ?? { average: 0, count: 0, stars: [0, 0, 0, 0, 0] };
}

/** The doctor comes from the login, so nobody can ask for another doctor's earnings. */
export async function getOperatorAnalytics(user: Id) {
  const doctor = await DoctorModel.findOne({ user }).select("_id").lean();
  if (!doctor) throw new AppError(403, "You can see your figures after our team approves your profile.");

  const [visits, feedback, reviews] = await Promise.all([
    summariseVisits(doctor._id),
    summariseFeedback(doctor._id),
    listDoctorReviews(doctor._id),
  ]);
  return { ...visits, feedback, reviews: reviews.slice(0, 3) };
}
