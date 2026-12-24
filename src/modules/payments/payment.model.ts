import mongoose from "mongoose";

export const paymentStatuses = ["unpaid", "paid", "failed", "cancelled", "review", "refunded"] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

/** "visit-cancelled" is a paid visit that an admin cancelled. The others are payments we could not match to a visit. */
export const reviewReasons = ["risky", "slot-taken", "cancelled", "paid-twice", "visit-cancelled"] as const;
export type ReviewReason = (typeof reviewReasons)[number];

export interface Payment {
  /** Our own reference, sent to SSLCommerz as tran_id. */
  transactionId: string;
  appointment: mongoose.Types.ObjectId;
  patient: mongoose.Types.ObjectId;
  doctor: mongoose.Types.ObjectId;
  amount: number;
  currency: "BDT";
  /** "review" means the money arrived but an admin must look at it, for example to refund it. */
  status: PaymentStatus;
  reviewReason?: ReviewReason;
  validationId?: string;
  bankTransactionId?: string;
  /** What the patient paid with, for example VISA-Dutch Bangla. */
  method?: string;
  paidAt?: Date;
  refundedAt?: Date;
  /** The reference SSLCommerz gave for the refund. */
  refundReference?: string;
  /** The admin who settled a payment that was in review. */
  settledBy?: mongoose.Types.ObjectId;
  createdAt: Date;
}

const id = (ref: string) => ({ type: mongoose.Schema.Types.ObjectId, ref, required: true });

const paymentSchema = new mongoose.Schema<Payment>(
  {
    transactionId: { type: String, required: true, unique: true },
    appointment: { ...id("Appointment"), index: true },
    patient: { ...id("User"), index: true },
    doctor: id("Doctor"),
    amount: { type: Number, required: true, min: 10, max: 500_000 },
    currency: { type: String, enum: ["BDT"], default: "BDT" },
    status: { type: String, enum: paymentStatuses, default: "unpaid", index: true },
    reviewReason: { type: String, enum: reviewReasons },
    validationId: { type: String },
    bankTransactionId: { type: String },
    method: { type: String },
    paidAt: { type: Date },
    refundedAt: { type: Date },
    refundReference: { type: String, trim: true, maxlength: 80 },
    settledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

export const PaymentModel = mongoose.model<Payment>("Payment", paymentSchema);
