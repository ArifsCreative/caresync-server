import mongoose from "mongoose";

export const licenceTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export type LicenceType = (typeof licenceTypes)[number];

export interface Licence {
  user: mongoose.Types.ObjectId;
  contentType: LicenceType;
  image: Buffer;
  updatedAt: Date;
}

// Kept in the database and not on an image host, because a public link to a licence could be opened by anyone.
const licenceSchema = new mongoose.Schema<Licence>(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    contentType: { type: String, enum: licenceTypes, required: true },
    image: { type: Buffer, required: true },
  },
  { timestamps: true },
);

export const LicenceModel = mongoose.model<Licence>("Licence", licenceSchema);
