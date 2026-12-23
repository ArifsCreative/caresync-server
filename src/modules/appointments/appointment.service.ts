import mongoose from "mongoose";
import { consumeRateLimit } from "../../middleware/rate-limit.js";
import { AppError } from "../../utils/app-error.js";
import { dhakaDate, dhakaTime } from "../../utils/dhaka-time.js";
import type { Clinic } from "../clinics/clinic.model.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import { type Payment, PaymentModel } from "../payments/payment.model.js";
import { assertPaymentsReady } from "../payments/sslcommerz.js";
import { freeFilter, type Slot, SlotModel } from "../slots/slot.model.js";
import { type Appointment, AppointmentModel } from "./appointment.model.js";
import type { BookingInput } from "./appointment.schema.js";

/** How long a slot is kept while the patient pays. */
const HOLD_MINUTES = 20;
/** Trying again renews the hold, but never past this age, so nobody can block a slot without paying. */
const MAX_HOLD_MINUTES = 60;
const MAX_UNPAID = 3;
const TAKEN = "Someone else has just taken this slot. Please choose another one.";

type Id = mongoose.Types.ObjectId;
const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000);

/** What the patient saw when they booked. If the doctor has changed any of it, the hold fails. */
type AgreedVisit = Pick<Slot, "startsAt" | "endsAt" | "mode" | "fee">;

/**
 * Takes the slot for one appointment in a single database step, so when two
 * patients try at the same moment only one of them can succeed.
 */
async function holdSlot(slot: Id, agreed: AgreedVisit, appointment: Id, heldUntil: Date): Promise<boolean> {
  if (agreed.startsAt <= new Date()) return false;
  const previous = await SlotModel.findOneAndUpdate(
    {
      _id: slot,
      startsAt: agreed.startsAt,
      endsAt: agreed.endsAt,
      mode: agreed.mode,
      fee: agreed.fee,
      $or: [...freeFilter().$or, { status: "held" as const, appointment }],
    },
    { status: "held", heldUntil, appointment },
    { returnDocument: "before" },
  ).lean();
  if (!previous) return false;

  if (previous.appointment && !previous.appointment.equals(appointment)) {
    // The person who held it before did not pay in time.
    await AppointmentModel.updateOne({ _id: previous.appointment, status: "pending" }, { status: "cancelled" });
  }
  return true;
}

async function releaseSlot(slot: Id, appointment: Id) {
  await SlotModel.updateOne(
    { _id: slot, appointment, status: "held" },
    { $set: { status: "open" }, $unset: { heldUntil: 1, appointment: 1 } },
  );
}

/** Holds a slot and saves the booking as pending. It is confirmed only once SSLCommerz says it is paid. */
export async function createAppointment(patient: Id, input: BookingInput): Promise<string> {
  assertPaymentsReady();
  await consumeRateLimit({ key: `book:${patient}`, max: 20, windowMinutes: 60 });

  const slot = await SlotModel.findById(input.slotId).lean();
  if (!slot) throw new AppError(404, "We could not find this slot.");
  const doctor = await DoctorModel.findOne({ _id: slot.doctor, status: "approved" }).select("name clinic").lean();
  if (!doctor) throw new AppError(404, "This doctor does not take bookings right now.");

  const { symptoms, phone } = input;
  // Pressing the button again, or coming back from a failed payment, continues the same booking.
  const existing = await AppointmentModel.findOneAndUpdate(
    { patient, slot: slot._id, status: "pending", createdAt: mongoose.trusted({ $gt: minutesFromNow(-MAX_HOLD_MINUTES) }) },
    { symptoms, phone },
  ).lean();
  if (existing) return String(existing._id);

  const pending = await AppointmentModel.find({ patient, status: "pending" }).select("_id").lean();
  const unpaid = await SlotModel.countDocuments({
    status: "held",
    heldUntil: mongoose.trusted({ $gt: new Date() }),
    appointment: mongoose.trusted({ $in: pending.map((item) => item._id) }),
  });
  if (unpaid >= MAX_UNPAID) {
    throw new AppError(409, `You already have ${MAX_UNPAID} unpaid bookings. Pay for one of them or wait 20 minutes.`);
  }

  await AppointmentModel.init(); // the index that refuses double bookings must exist before the first booking
  const _id = new mongoose.Types.ObjectId();
  if (!(await holdSlot(slot._id, slot, _id, minutesFromNow(HOLD_MINUTES)))) throw new AppError(409, TAKEN);
  try {
    // Everything about the visit comes from the database. The form sends only the slot, symptoms and phone.
    await AppointmentModel.create({
      _id,
      patient,
      doctor: slot.doctor,
      clinic: doctor.clinic,
      slot: slot._id,
      doctorName: doctor.name,
      startsAt: slot.startsAt,
      endsAt: slot.endsAt,
      mode: slot.mode,
      fee: slot.fee,
      symptoms,
      phone,
    });
  } catch (error) {
    await releaseSlot(slot._id, _id);
    throw error;
  }
  return String(_id);
}

/** Finds a pending booking of this patient and renews its hold, ready for a payment. */
export async function prepareForPayment(patient: Id, appointmentId: string) {
  const appointment = await AppointmentModel.findOne({ _id: appointmentId, patient }).lean();
  if (!appointment) throw new AppError(404, "We could not find this booking.");
  if (appointment.paymentStatus === "paid") throw new AppError(409, "This booking is already paid.");
  if (appointment.status !== "pending") throw new AppError(409, "This booking has ended. Please choose a slot again.");

  const lastMoment = new Date(appointment.createdAt.getTime() + MAX_HOLD_MINUTES * 60_000);
  const heldUntil = new Date(Math.min(minutesFromNow(HOLD_MINUTES).getTime(), lastMoment.getTime()));
  const held = heldUntil > new Date() && (await holdSlot(appointment.slot, appointment, appointment._id, heldUntil));
  if (!held) {
    await AppointmentModel.updateOne({ _id: appointment._id, status: "pending" }, { status: "cancelled" });
    throw new AppError(409, "Your hold on this slot has ended. Please choose a slot again.");
  }
  return appointment;
}

export type ConfirmResult = "confirmed" | "cancelled" | "slot-taken" | "paid-twice";

/**
 * Turns a verified payment into a confirmed appointment. Each step can run again
 * without harm, because SSLCommerz may report the same payment more than once.
 */
export async function confirmPaidAppointment(appointmentId: Id, payment: Id): Promise<ConfirmResult> {
  const appointment = await AppointmentModel.findById(appointmentId).lean();
  if (!appointment) return "cancelled";
  if (appointment.payment) return appointment.payment.equals(payment) ? "confirmed" : "paid-twice";
  if (appointment.status !== "pending") return "slot-taken";

  // A hold that ran out still counts while nobody else has taken the slot.
  const { matchedCount } = await SlotModel.updateOne(
    { _id: appointment.slot, appointment: appointmentId, status: mongoose.trusted({ $in: ["held", "booked"] }) },
    { $set: { status: "booked" }, $unset: { heldUntil: 1 } },
  );
  if (matchedCount === 0) {
    await AppointmentModel.updateOne({ _id: appointmentId, status: "pending" }, { status: "cancelled" });
    return "slot-taken";
  }

  await AppointmentModel.updateOne(
    { _id: appointmentId, status: "pending" },
    { status: "confirmed", paymentStatus: "paid", payment },
  );
  const saved = await AppointmentModel.findById(appointmentId).select("payment").lean();
  return saved?.payment?.equals(payment) ? "confirmed" : "paid-twice";
}

export async function getOwnAppointment(patient: Id, appointmentId: string) {
  const [appointment, payment] = await Promise.all([
    AppointmentModel.findOne({ _id: appointmentId, patient })
      .populate<{ clinic: Clinic }>("clinic")
      .populate<{ doctor: { slug: string } }>("doctor", "slug")
      .lean<(Omit<Appointment, "clinic" | "doctor"> & { _id: Id; clinic: Clinic; doctor: { slug: string } }) | null>(),
    PaymentModel.findOne({ appointment: appointmentId, patient })
      // A finished payment matters more than a later attempt that was abandoned.
      .sort({ paidAt: -1, createdAt: -1 })
      .lean<(Payment & { _id: Id }) | null>(),
  ]);
  if (!appointment) throw new AppError(404, "We could not find this booking.");

  return {
    id: String(appointment._id),
    doctor: { name: appointment.doctorName, slug: appointment.doctor.slug },
    clinic: { name: appointment.clinic.name, address: appointment.clinic.address },
    date: dhakaDate(appointment.startsAt),
    start: dhakaTime(appointment.startsAt),
    end: dhakaTime(appointment.endsAt),
    mode: appointment.mode,
    fee: appointment.fee,
    symptoms: appointment.symptoms,
    status: appointment.status,
    paymentStatus: appointment.paymentStatus,
    payment: payment && {
      transactionId: payment.transactionId,
      status: payment.status,
      amount: payment.amount,
      method: payment.method ?? null,
      paidAt: payment.paidAt ?? null,
    },
  };
}
