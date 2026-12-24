import { randomBytes } from "node:crypto";
import mongoose from "mongoose";
import { consumeRateLimit } from "../../middleware/rate-limit.js";
import { confirmPaidAppointment, prepareForPayment } from "../appointments/appointment.service.js";
import { ClinicModel } from "../clinics/clinic.model.js";
import type { UserDocument } from "../users/user.model.js";
import { type Payment, PaymentModel, type PaymentStatus } from "./payment.model.js";
import { assertPaymentsReady, openCheckout, verifyPayment } from "./sslcommerz.js";

type StoredPayment = Payment & { _id: mongoose.Types.ObjectId };
type Id = mongoose.Types.ObjectId;

/** The money arrived, so no later message from SSLCommerz may change these. */
const finished: PaymentStatus[] = ["paid", "review", "refunded"];

/** Starts a new payment attempt and returns the address of the SSLCommerz page. */
export async function startPayment(user: UserDocument, appointmentId: string): Promise<string> {
  assertPaymentsReady();
  await consumeRateLimit({ key: `pay:${user.id}`, max: 15, windowMinutes: 15 });
  const appointment = await prepareForPayment(user._id, appointmentId);
  const clinic = await ClinicModel.findById(appointment.clinic).select("city").lean();

  const payment = await PaymentModel.create({
    transactionId: `CS${randomBytes(12).toString("hex").toUpperCase()}`,
    appointment: appointment._id,
    patient: user._id,
    doctor: appointment.doctor,
    amount: appointment.fee,
  });
  return openCheckout({
    transactionId: payment.transactionId,
    amount: payment.amount,
    city: clinic?.city ?? "Dhaka",
    customer: { name: user.name, email: user.email, phone: appointment.phone },
  });
}

/** Checks one payment with SSLCommerz and confirms the appointment if it is paid. Safe to run many times. */
async function settle(payment: StoredPayment, validationId?: string): Promise<void> {
  if (finished.includes(payment.status)) return;
  const verified = await verifyPayment(payment.transactionId, payment.amount, validationId);
  if (!verified) return;

  const { risky, ...details } = verified;
  const result = risky ? "risky" : await confirmPaidAppointment(payment.appointment, payment._id);
  // Saved last, so if anything above fails the next message from SSLCommerz finishes the work.
  await PaymentModel.updateOne(
    { _id: payment._id, status: mongoose.trusted({ $nin: finished }) },
    {
      ...details,
      paidAt: new Date(),
      ...(result === "confirmed" ? { status: "paid" } : { status: "review", reviewReason: result }),
    },
  );
}

export type CallbackKind = "success" | "fail" | "cancel" | "ipn";

/**
 * Handles a message that says a payment succeeded, failed or was cancelled.
 * Anyone could send one, so it only tells us which payment to look at.
 * Returns the appointment to show, or null when we do not know the transaction.
 */
export async function handleCallback(
  kind: CallbackKind,
  transactionId: string,
  validationId?: string,
): Promise<string | null> {
  const payment = await PaymentModel.findOne({ transactionId }).lean<StoredPayment>();
  if (!payment) return null;

  if (kind === "success" || kind === "ipn") await settle(payment, validationId);
  else {
    // The slot stays held, so the patient can try again. A real payment that arrives later still counts.
    await PaymentModel.updateOne(
      { _id: payment._id, status: "unpaid" },
      { status: kind === "fail" ? "failed" : "cancelled" },
    );
  }
  return String(payment.appointment);
}

/** For a patient who paid but whose page never came back: asks SSLCommerz about their recent attempts. */
export async function recheckPayments(patient: Id, appointmentId: string): Promise<void> {
  await consumeRateLimit({ key: `recheck:${patient}`, max: 30, windowMinutes: 15 });
  const payments = await PaymentModel.find({ appointment: appointmentId, patient })
    .sort({ createdAt: -1 })
    .limit(5)
    .lean<StoredPayment[]>();
  for (const payment of payments) await settle(payment);
}

/** Every payment this patient tried, newest first. */
export async function listOwnPayments(patient: Id) {
  const payments = await PaymentModel.find({ patient })
    .sort({ createdAt: -1 })
    .limit(100)
    .populate<{ doctor: { name: string } | null }>("doctor", "name")
    .lean();
  return payments.map((payment) => ({
    transactionId: payment.transactionId,
    appointmentId: String(payment.appointment),
    doctor: payment.doctor?.name ?? "CareSync doctor",
    amount: payment.amount,
    status: payment.status,
    method: payment.method ?? null,
    date: payment.paidAt ?? payment.createdAt,
  }));
}
