import mongoose from "mongoose";

export interface Review {
  doctor: mongoose.Types.ObjectId;
  /** The visit it is about. Missing on demo reviews. */
  appointment?: mongoose.Types.ObjectId;
  patientName: string;
  rating: number;
  comment: string;
  createdAt: Date;
}

const reviewSchema = new mongoose.Schema<Review>(
  {
    doctor: { type: mongoose.Schema.Types.ObjectId, ref: "Doctor", required: true },
    appointment: { type: mongoose.Schema.Types.ObjectId, ref: "Appointment" },
    patientName: { type: String, required: true, trim: true, maxlength: 80 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true, maxlength: 600 },
  },
  { timestamps: true },
);

reviewSchema.index({ doctor: 1, createdAt: -1 });
// One visit can have only one review, even when two requests arrive together.
reviewSchema.index({ appointment: 1 }, { unique: true, partialFilterExpression: { appointment: { $exists: true } } });
reviewSchema.index({ rating: -1, createdAt: -1 });

export const ReviewModel = mongoose.model<Review>("Review", reviewSchema);
