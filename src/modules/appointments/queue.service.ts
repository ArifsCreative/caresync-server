import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { addDays, dhakaDate, dhakaTime, fromDhaka } from "../../utils/dhaka-time.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import type { User } from "../users/user.model.js";
import { type Appointment, AppointmentModel } from "./appointment.model.js";
import type { RecordInput, VisitAction } from "./queue.schema.js";

type Id = mongoose.Types.ObjectId;
type Visit = Omit<Appointment, "patient"> & { _id: Id; patient: Pick<User, "name" | "avatarUrl" | "bio"> & { _id: Id } };

const NOT_FOUND = "We could not find this visit.";

/** The doctor comes from the login, so nobody can ask for another doctor's patients. */
async function findDoctorId(user: Id): Promise<Id> {
  const doctor = await DoctorModel.findOne({ user }).select("_id").lean();
  if (!doctor) throw new AppError(403, "You can see patients after our team approves your profile.");
  return doctor._id;
}

const startOfTomorrow = () => fromDhaka(addDays(dhakaDate(new Date()), 1));

function toRow(visit: Visit) {
  return {
    id: String(visit._id),
    patient: { name: visit.patient.name, avatarUrl: visit.patient.avatarUrl ?? null },
    date: dhakaDate(visit.startsAt),
    start: dhakaTime(visit.startsAt),
    end: dhakaTime(visit.endsAt),
    mode: visit.mode,
    symptoms: visit.symptoms,
    status: visit.status,
    attendance: visit.attendance ?? null,
    hasRecord: visit.record !== undefined,
  };
}

/** The paid visits of one day, and how many patients wait on each day from today on. */
export async function listQueue(user: Id, date = dhakaDate(new Date())) {
  const doctor = await findDoctorId(user);
  const [visits, days] = await Promise.all([
    AppointmentModel.find({
      doctor,
      paymentStatus: "paid",
      startsAt: mongoose.trusted({ $gte: fromDhaka(date), $lt: fromDhaka(addDays(date, 1)) }),
    })
      .sort({ startsAt: 1 })
      .populate("patient", "name avatarUrl")
      .lean<Visit[]>(),
    AppointmentModel.aggregate<{ date: string; count: number }>([
      { $match: { doctor, paymentStatus: "paid", startsAt: { $gte: fromDhaka(dhakaDate(new Date())) } } },
      {
        $group: {
          _id: { $dateToString: { date: "$startsAt", format: "%Y-%m-%d", timezone: "Asia/Dhaka" } },
          count: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
      { $limit: 14 },
      { $project: { _id: 0, date: "$_id", count: 1 } },
    ]),
  ]);
  return { date, visits: visits.map(toRow), days };
}

/** One visit with the patient's earlier visits to this same doctor. Other doctors' notes stay private. */
export async function getVisit(user: Id, visitId: string) {
  const doctor = await findDoctorId(user);
  const visit = await AppointmentModel.findOne({ _id: visitId, doctor, paymentStatus: "paid" })
    .populate("patient", "name avatarUrl bio")
    .lean<Visit | null>();
  if (!visit) throw new AppError(404, NOT_FOUND);

  const history = await AppointmentModel.find({
    doctor,
    patient: visit.patient._id,
    status: "completed",
    _id: mongoose.trusted({ $ne: visit._id }),
  })
    .sort({ startsAt: -1 })
    .limit(20)
    .lean();

  return {
    ...toRow(visit),
    phone: visit.phone,
    about: visit.patient.bio ?? null,
    record: visit.record ?? null,
    /** Attendance can be marked from the day of the visit, and "missed" only once it should have begun. */
    canCheckIn: visit.startsAt < startOfTomorrow(),
    canMarkMissed: visit.startsAt <= new Date(),
    history: history.map((past) => ({
      id: String(past._id),
      date: dhakaDate(past.startsAt),
      symptoms: past.symptoms,
      record: past.record ?? null,
    })),
  };
}

/** What each step needs to be true, and what it changes. Both happen in one database step. */
function planStep(action: VisitAction) {
  switch (action) {
    case "arrived":
      return {
        needs: { status: "confirmed" as const, startsAt: mongoose.trusted({ $lt: startOfTomorrow() }) },
        change: { $set: { attendance: "arrived" as const } },
      };
    case "missed":
      return {
        needs: { status: "confirmed" as const, startsAt: mongoose.trusted({ $lte: new Date() }) },
        change: { $set: { attendance: "missed" as const } },
      };
    case "undo":
      return { needs: { status: "confirmed" as const }, change: { $unset: { attendance: 1 as const } } };
    case "start":
      return {
        needs: { status: "confirmed" as const, attendance: "arrived" as const },
        change: { $set: { status: "in-progress" as const } },
      };
    case "complete":
      return {
        needs: { status: "in-progress" as const },
        change: { $set: { status: "completed" as const, completedAt: new Date() } },
      };
  }
}

export async function moveVisit(user: Id, visitId: string, action: VisitAction): Promise<void> {
  const doctor = await findDoctorId(user);
  const own = { _id: visitId, doctor, paymentStatus: "paid" as const };
  const { needs, change } = planStep(action);
  const { matchedCount } = await AppointmentModel.updateOne({ ...own, ...needs }, change);
  if (matchedCount > 0) return;

  const visit = await AppointmentModel.findOne(own).select("startsAt").lean();
  if (!visit) throw new AppError(404, NOT_FOUND);
  if (action === "arrived" && visit.startsAt >= startOfTomorrow()) {
    throw new AppError(409, "You can check a patient in on the day of the visit.");
  }
  if (action === "missed" && visit.startsAt > new Date()) {
    throw new AppError(409, "This visit has not begun yet.");
  }
  throw new AppError(409, "This visit is at another step now. Refresh the page to see it.");
}

/** Saves the prescription and notes. The doctor can still correct them after the visit. */
export async function saveRecord(user: Id, visitId: string, input: RecordInput): Promise<void> {
  const doctor = await findDoctorId(user);
  const own = { _id: visitId, doctor, paymentStatus: "paid" as const };
  const { matchedCount } = await AppointmentModel.updateOne(
    { ...own, status: mongoose.trusted({ $in: ["in-progress", "completed"] }) },
    { $set: { record: { ...input, issuedAt: new Date() } } },
    { runValidators: true },
  );
  if (matchedCount > 0) return;
  if (!(await AppointmentModel.exists(own))) throw new AppError(404, NOT_FOUND);
  throw new AppError(409, "Start the visit before you write the prescription.");
}
