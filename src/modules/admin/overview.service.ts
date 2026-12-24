import { fillMonths, monthOf, startOfLastMonths } from "../../utils/months.js";
import { AppointmentModel } from "../appointments/appointment.model.js";
import { DepartmentModel } from "../departments/department.model.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import { PaymentModel } from "../payments/payment.model.js";
import { TicketModel } from "../support/ticket.model.js";
import { UserModel, type UserRole } from "../users/user.model.js";
import { countDoctorsByStatus } from "./doctor-review.service.js";

const MONTHS = 6;
const TOP_SPECIALTIES = 5;

interface Month {
  month: string;
  payments: number;
  revenue: number;
}
interface Specialty {
  name: string;
  appointments: number;
  revenue: number;
}

async function countUsersByRole(): Promise<Record<UserRole, number>> {
  const rows = await UserModel.aggregate<{ _id: UserRole; count: number }>([
    { $group: { _id: "$role", count: { $sum: 1 } } },
  ]);
  const counts: Record<UserRole, number> = { patient: 0, operator: 0, admin: 0 };
  for (const row of rows) counts[row._id] = row.count;
  return counts;
}

/** Money in "review" is not revenue: it may have to go back to the patient. */
async function summarisePayments() {
  const [result] = await PaymentModel.aggregate<{
    byStatus: { _id: string; count: number; amount: number }[];
    months: Month[];
  }>([
    { $match: { status: { $in: ["paid", "review"] } } },
    {
      $facet: {
        byStatus: [{ $group: { _id: "$status", count: { $sum: 1 }, amount: { $sum: "$amount" } } }],
        months: [
          { $match: { status: "paid", paidAt: { $gte: startOfLastMonths(MONTHS) } } },
          { $group: { _id: monthOf("paidAt"), payments: { $sum: 1 }, revenue: { $sum: "$amount" } } },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, month: "$_id", payments: 1, revenue: 1 } },
        ],
      },
    },
  ]);
  const review = result?.byStatus.find(({ _id }) => _id === "review");
  return {
    revenue: result?.byStatus.find(({ _id }) => _id === "paid")?.amount ?? 0,
    toReview: { count: review?.count ?? 0, amount: review?.amount ?? 0 },
    months: fillMonths(result?.months ?? [], MONTHS, { payments: 0, revenue: 0 }),
  };
}

/** Paid visits that are still ahead or happening now. */
const countActiveAppointments = () =>
  AppointmentModel.aggregate<{ count: number }>([
    {
      $match: {
        paymentStatus: "paid",
        $or: [
          { status: "in-progress" },
          { status: "confirmed", attendance: { $ne: "missed" }, endsAt: { $gt: new Date() } },
        ],
      },
    },
    { $count: "count" },
  ]).then(([row]) => row?.count ?? 0);

/** The departments with the most paid visits. */
const listTopSpecialties = () =>
  AppointmentModel.aggregate<Specialty>([
    { $match: { paymentStatus: "paid" } },
    { $group: { _id: "$doctor", appointments: { $sum: 1 }, revenue: { $sum: "$fee" } } },
    { $lookup: { from: DoctorModel.collection.name, localField: "_id", foreignField: "_id", as: "doctor" } },
    { $unwind: "$doctor" },
    {
      $group: {
        _id: "$doctor.department",
        appointments: { $sum: "$appointments" },
        revenue: { $sum: "$revenue" },
      },
    },
    { $lookup: { from: DepartmentModel.collection.name, localField: "_id", foreignField: "_id", as: "department" } },
    { $unwind: "$department" },
    { $sort: { appointments: -1, revenue: -1, _id: 1 } },
    { $limit: TOP_SPECIALTIES },
    { $project: { _id: 0, name: "$department.name", appointments: 1, revenue: 1 } },
  ]);

export async function getOverview() {
  const [users, doctors, payments, activeAppointments, topSpecialties, openTickets] = await Promise.all([
    countUsersByRole(),
    countDoctorsByStatus(),
    summarisePayments(),
    countActiveAppointments(),
    listTopSpecialties(),
    TicketModel.countDocuments({ status: "open" }),
  ]);
  return { users, doctors, ...payments, activeAppointments, topSpecialties, openTickets };
}
