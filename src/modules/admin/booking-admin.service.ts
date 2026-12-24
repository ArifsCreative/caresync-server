import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { dhakaDate, dhakaTime } from "../../utils/dhaka-time.js";
import { escapeRegex } from "../../utils/escape-regex.js";
import { type Appointment, AppointmentModel } from "../appointments/appointment.model.js";
import { type HeldSlot, isHeldFor } from "../appointments/patient-appointment.service.js";
import type { Clinic } from "../clinics/clinic.model.js";
import { PaymentModel } from "../payments/payment.model.js";
import { SlotModel } from "../slots/slot.model.js";
import { type User, UserModel } from "../users/user.model.js";
import { type BookingListInput, PAGE_SIZE } from "./admin.schema.js";

type Id = mongoose.Types.ObjectId;
type Booking = Omit<Appointment, "patient" | "clinic" | "slot"> & {
  _id: Id;
  patient: Pick<User, "name" | "email"> | null;
  clinic: Clinic;
  slot: HeldSlot | null;
};

/** People whose name or email contains the text, for searching bookings and payments. */
export async function findPeople(pattern: RegExp): Promise<Id[]> {
  const users = await UserModel.find({ $or: [{ name: pattern }, { email: pattern }] })
    .select("_id")
    .limit(500)
    .lean();
  return users.map(({ _id }) => _id);
}

/** Every booking on the site. Symptoms, notes and prescriptions stay between the patient and the doctor. */
export async function listBookings({ q, status, page }: BookingListInput) {
  const filter: mongoose.QueryFilter<Appointment> = {};
  if (status) filter.status = status;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ doctorName: pattern }, { patient: mongoose.trusted({ $in: await findPeople(pattern) }) }];
  }
  const [bookings, total] = await Promise.all([
    AppointmentModel.find(filter)
      .select("-symptoms -record -phone")
      .sort({ startsAt: -1, _id: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate("patient", "name email")
      .populate("clinic", "name city")
      .populate("slot", "status heldUntil appointment")
      .lean<Booking[]>(),
    AppointmentModel.countDocuments(filter),
  ]);
  return {
    bookings: bookings.map((booking) => ({
      id: String(booking._id),
      patient: { name: booking.patient?.name ?? "Deleted account", email: booking.patient?.email ?? null },
      doctor: booking.doctorName,
      clinic: `${booking.clinic.name}, ${booking.clinic.city}`,
      date: dhakaDate(booking.startsAt),
      start: dhakaTime(booking.startsAt),
      mode: booking.mode,
      fee: booking.fee,
      status: booking.status,
      attendance: booking.attendance ?? null,
      paymentStatus: booking.paymentStatus,
      canPay: booking.status === "pending" && isHeldFor(booking.slot, booking._id),
    })),
    total,
    page,
    pages: Math.ceil(total / PAGE_SIZE),
  };
}

/**
 * Cancels a paid visit, for example when the doctor falls ill, and sends its payment to review for a refund.
 * If a step fails halfway, pressing the button again finishes the rest.
 */
export async function cancelPaidVisit(bookingId: string): Promise<string> {
  await AppointmentModel.updateOne(
    { _id: bookingId, status: "confirmed", paymentStatus: "paid" },
    {
      $set: { status: "cancelled", cancelledBy: "admin", paymentStatus: "unpaid" },
      $unset: { payment: 1, attendance: 1 },
    },
  );
  const booking = await AppointmentModel.findById(bookingId).select("status cancelledBy slot").lean();
  if (!booking) throw new AppError(404, "We could not find this booking.");
  if (booking.cancelledBy !== "admin") {
    throw new AppError(409, "Only a paid visit that has not started can be cancelled here.");
  }

  await SlotModel.updateOne(
    { _id: booking.slot, appointment: booking._id, status: "booked" },
    { $set: { status: "open" }, $unset: { appointment: 1 } },
  );
  await PaymentModel.updateOne(
    { appointment: booking._id, status: "paid" },
    { status: "review", reviewReason: "visit-cancelled" },
  );
  return "Visit cancelled. Its payment now waits under Payments for a refund.";
}
