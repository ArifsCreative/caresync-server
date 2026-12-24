import type mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { dhakaDate, dhakaTime } from "../../utils/dhaka-time.js";
import type { Clinic } from "../clinics/clinic.model.js";
import type { Doctor } from "../doctors/doctor.model.js";
import { type Payment, PaymentModel } from "../payments/payment.model.js";
import { recheckPayments } from "../payments/payment.service.js";
import { ReviewModel } from "../reviews/review.model.js";
import type { Slot } from "../slots/slot.model.js";
import type { User } from "../users/user.model.js";
import { type Appointment, AppointmentModel } from "./appointment.model.js";
import { releaseSlot } from "./appointment.service.js";

type Id = mongoose.Types.ObjectId;
type DoctorCard = Pick<Doctor, "slug" | "qualifications" | "registrationNumber">;
export type HeldSlot = Pick<Slot, "status" | "heldUntil" | "appointment">;
type Populated = Omit<Appointment, "doctor" | "clinic" | "slot"> & {
  _id: Id;
  doctor: DoctorCard;
  clinic: Clinic;
  /** Null when the doctor removed the slot after the hold ran out. */
  slot: HeldSlot | null;
};

export function isHeldFor(slot: HeldSlot | null, appointment: Id): boolean {
  return (
    slot?.status === "held" &&
    slot.appointment?.equals(appointment) === true &&
    slot.heldUntil !== undefined &&
    slot.heldUntil > new Date()
  );
}

function toSummary(appointment: Populated) {
  const canPay = appointment.status === "pending" && isHeldFor(appointment.slot, appointment._id);
  return {
    id: String(appointment._id),
    doctor: { name: appointment.doctorName, slug: appointment.doctor.slug },
    clinic: { name: appointment.clinic.name, address: appointment.clinic.address },
    date: dhakaDate(appointment.startsAt),
    start: dhakaTime(appointment.startsAt),
    end: dhakaTime(appointment.endsAt),
    ended: appointment.endsAt <= new Date(),
    mode: appointment.mode,
    fee: appointment.fee,
    symptoms: appointment.symptoms,
    status: appointment.status,
    paymentStatus: appointment.paymentStatus,
    attendance: appointment.attendance ?? null,
    cancelledBy: appointment.cancelledBy ?? null,
    /** A pending booking whose hold ran out still says "pending", but it no longer keeps the slot. */
    canPay,
    payUntil: canPay ? appointment.slot!.heldUntil! : null,
    hasRecord: appointment.record !== undefined,
  };
}

const findOwn = (filter: { patient: Id; _id?: string }) =>
  AppointmentModel.find(filter)
    .sort({ startsAt: -1 })
    .limit(100)
    .populate("clinic")
    .populate("doctor", "slug qualifications registrationNumber")
    .populate("slot", "status heldUntil appointment")
    .lean<Populated[]>();

export async function listOwnAppointments(patient: Id) {
  const [appointments, reviewed] = await Promise.all([
    findOwn({ patient }),
    AppointmentModel.aggregate<{ _id: Id }>([
      { $match: { patient, status: "completed" } },
      { $lookup: { from: ReviewModel.collection.name, localField: "_id", foreignField: "appointment", as: "reviews" } },
      { $match: { "reviews.0": { $exists: true } } },
      { $project: { _id: 1 } },
    ]),
  ]);
  const reviewedIds = new Set(reviewed.map(({ _id }) => String(_id)));
  return appointments.map((appointment) => ({
    ...toSummary(appointment),
    reviewed: reviewedIds.has(String(appointment._id)),
  }));
}

/** One booking with everything the patient may read: the payment, the prescription and the notes. */
export async function getOwnAppointment(patient: Id, appointmentId: string) {
  const [[appointment], payments, review, account] = await Promise.all([
    findOwn({ _id: appointmentId, patient }),
    PaymentModel.find({ appointment: appointmentId, patient })
      // A finished payment matters more than a later attempt that was abandoned.
      .sort({ paidAt: -1, createdAt: -1 })
      .lean<(Payment & { _id: Id })[]>(),
    ReviewModel.findOne({ appointment: appointmentId }).select("rating comment").lean(),
    AppointmentModel.findOne({ _id: appointmentId, patient })
      .select("patient")
      .populate<{ patient: Pick<User, "name"> }>("patient", "name")
      .lean(),
  ]);
  if (!appointment || !account) throw new AppError(404, "We could not find this booking.");

  // After a double payment there are two. The visit knows which one confirmed it.
  const payment = payments.find(({ _id }) => appointment.payment?.equals(_id)) ?? payments[0] ?? null;
  const { slug, qualifications, registrationNumber } = appointment.doctor;
  return {
    ...toSummary(appointment),
    doctor: { name: appointment.doctorName, slug, qualifications, registrationNumber },
    patient: { name: account.patient.name, phone: appointment.phone },
    payment: payment && {
      transactionId: payment.transactionId,
      status: payment.status,
      amount: payment.amount,
      method: payment.method ?? null,
      paidAt: payment.paidAt ?? null,
    },
    record: appointment.record ?? null,
    review: review && { rating: review.rating, comment: review.comment },
    reviewed: review !== null,
  };
}

/** Cancels a booking that is not paid yet and gives the slot back at once. */
export async function cancelAppointment(patient: Id, appointmentId: string): Promise<void> {
  // The patient may have paid a moment ago in another tab. A paid visit must not disappear.
  await recheckPayments(patient, appointmentId);
  const cancelled = await AppointmentModel.findOneAndUpdate(
    { _id: appointmentId, patient, status: "pending" },
    { status: "cancelled", cancelledBy: "patient" },
  ).lean();
  if (cancelled) return releaseSlot(cancelled.slot, cancelled._id);

  const appointment = await AppointmentModel.findOne({ _id: appointmentId, patient }).select("status").lean();
  if (!appointment) throw new AppError(404, "We could not find this booking.");
  if (appointment.status === "cancelled") throw new AppError(409, "This booking is already cancelled.");
  throw new AppError(409, "This visit is paid, so it cannot be cancelled here. Please call the clinic.");
}
