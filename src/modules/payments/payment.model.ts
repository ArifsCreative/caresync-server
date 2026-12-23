import mongoose from "mongoose";

export const paymentStatuses = ["unpaid", "paid", "failed", "cancelled", "review"] as const;
export type PaymentStatus = (typeof paymentStatuses)[number];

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
  reviewReason?: "risky" | "slot-taken" | "cancelled" | "paid-twice";
  validationId?: string;
  bankTransactionId?: string;
  /** What the patient paid with, for example VISA-Dutch Bangla. */
  method?: string;
  paidAt?: Date;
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
    reviewReason: { type: String, enum: ["risky", "slot-taken", "cancelled", "paid-twice"] },
    validationId: { type: String },
    bankTransactionId: { type: String },
    method: { type: String },
    paidAt: { type: Date },
  },
  { timestamps: true },
);

export const PaymentModel = mongoose.model<Payment>("Payment", paymentSchema);
