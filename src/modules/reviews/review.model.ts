import mongoose from "mongoose";

export interface Review {
  doctor: mongoose.Types.ObjectId;
  patientName: string;
  rating: number;
  comment: string;
  createdAt: Date;
}

const reviewSchema = new mongoose.Schema<Review>(
  {
    doctor: { type: mongoose.Schema.Types.ObjectId, ref: "Doctor", required: true },
    patientName: { type: String, required: true, trim: true, maxlength: 80 },
    rating: { type: Number, required: true, min: 1, max: 5 },
    comment: { type: String, required: true, trim: true, maxlength: 600 },
  },
  { timestamps: true },
);

reviewSchema.index({ doctor: 1, createdAt: -1 });
reviewSchema.index({ rating: -1, createdAt: -1 });

export const ReviewModel = mongoose.model<Review>("Review", reviewSchema);
