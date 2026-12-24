import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { escapeRegex } from "../../utils/escape-regex.js";
import { AppointmentModel } from "../appointments/appointment.model.js";
import { confirmPaidAppointment, releaseSlot } from "../appointments/appointment.service.js";
import { type Payment, PaymentModel, type PaymentStatus, paymentStatuses } from "../payments/payment.model.js";
import type { User, UserDocument } from "../users/user.model.js";
import { PAGE_SIZE, type PaymentListInput, type SettleInput } from "./admin.schema.js";
import { findPeople } from "./booking-admin.service.js";

type Id = mongoose.Types.ObjectId;
type Transaction = Omit<Payment, "patient" | "doctor"> & {
  _id: Id;
  patient: Pick<User, "name" | "email"> | null;
  doctor: { name: string } | null;
};

/** How many payments have each status and what they add up to, whatever the list below shows. */
async function totalByStatus(): Promise<Record<PaymentStatus, { count: number; amount: number }>> {
  const rows = await PaymentModel.aggregate<{ _id: PaymentStatus; count: number; amount: number }>([
    { $group: { _id: "$status", count: { $sum: 1 }, amount: { $sum: "$amount" } } },
  ]);
  const known = new Map(rows.map(({ _id, count, amount }) => [_id, { count, amount }]));
  return Object.fromEntries(
    paymentStatuses.map((status) => [status, known.get(status) ?? { count: 0, amount: 0 }]),
  ) as Record<PaymentStatus, { count: number; amount: number }>;
}

export async function listTransactions({ q, status, page }: PaymentListInput) {
  const filter: mongoose.QueryFilter<Payment> = {};
  if (status) filter.status = status;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), "i");
    filter.$or = [
      { transactionId: pattern },
      { bankTransactionId: pattern },
      { patient: mongoose.trusted({ $in: await findPeople(pattern) }) },
    ];
  }
  const [payments, total, totals] = await Promise.all([
    PaymentModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate("patient", "name email")
      .populate("doctor", "name")
      .lean<Transaction[]>(),
    PaymentModel.countDocuments(filter),
    totalByStatus(),
  ]);
  return {
    payments: payments.map((payment) => ({
      id: String(payment._id),
      transactionId: payment.transactionId,
      bankTransactionId: payment.bankTransactionId ?? null,
      patient: { name: payment.patient?.name ?? "Deleted account", email: payment.patient?.email ?? null },
      doctor: payment.doctor?.name ?? "CareSync doctor",
      amount: payment.amount,
      method: payment.method ?? null,
      status: payment.status,
      reviewReason: payment.reviewReason ?? null,
      refundReference: payment.refundReference ?? null,
      date: payment.paidAt ?? payment.createdAt,
      refundedAt: payment.refundedAt ?? null,
    })),
    totals,
    total,
    page,
    pages: Math.ceil(total / PAGE_SIZE),
  };
}

/** SSLCommerz marked the payment as risky, and an admin has checked that it is fine. */
async function acceptPayment(payment: Payment & { _id: Id }, admin: Id): Promise<string> {
  if (payment.reviewReason !== "risky") throw new AppError(409, "This payment can only be refunded.");
  const result = await confirmPaidAppointment(payment.appointment, payment._id);
  await PaymentModel.updateOne(
    { _id: payment._id, status: "review" },
    result === "confirmed" ? { status: "paid", settledBy: admin } : { reviewReason: result },
  );
  if (result !== "confirmed") {
    throw new AppError(409, "The booking is no longer waiting for this payment. Please refund it instead.");
  }
  return "Payment accepted. The visit is confirmed.";
}

/** Records a refund that the admin has already made in the SSLCommerz panel. No money moves from here. */
async function recordRefund(payment: Payment & { _id: Id }, admin: Id, reference: string): Promise<string> {
  if (payment.reviewReason === "risky") {
    // The booking goes first, so nobody can accept the payment while it is being refunded.
    const cancelled = await AppointmentModel.findOneAndUpdate(
      { _id: payment.appointment, status: "pending" },
      { status: "cancelled", cancelledBy: "admin" },
    ).lean();
    if (cancelled) await releaseSlot(cancelled.slot, cancelled._id);
  }
  if (await AppointmentModel.exists({ _id: payment.appointment, payment: payment._id })) {
    throw new AppError(409, "This payment already belongs to a confirmed visit. Cancel the visit first.");
  }
  const { matchedCount } = await PaymentModel.updateOne(
    { _id: payment._id, status: "review" },
    { status: "refunded", refundedAt: new Date(), refundReference: reference, settledBy: admin },
    { runValidators: true },
  );
  if (matchedCount === 0) throw new AppError(409, "This payment has changed. Refresh the page.");
  return "Refund recorded. The patient can see it in their payment history.";
}

export async function settlePayment(admin: UserDocument, paymentId: string, input: SettleInput): Promise<string> {
  const payment = await PaymentModel.findById(paymentId).lean<(Payment & { _id: Id }) | null>();
  if (!payment) throw new AppError(404, "We could not find this payment.");
  if (payment.status !== "review") throw new AppError(409, "This payment does not need a decision.");
  return input.action === "accept"
    ? acceptPayment(payment, admin._id)
    : recordRefund(payment, admin._id, input.reference);
}
