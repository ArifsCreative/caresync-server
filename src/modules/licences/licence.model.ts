import mongoose from "mongoose";
import { type ImageType, imageTypes } from "../../utils/image-type.js";

export interface Licence {
  user: mongoose.Types.ObjectId;
  contentType: ImageType;
  image: Buffer;
  updatedAt: Date;
}

// Kept in the database and not on an image host, because a public link to a licence could be opened by anyone.
const licenceSchema = new mongoose.Schema<Licence>(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    contentType: { type: String, enum: imageTypes, required: true },
    image: { type: Buffer, required: true },
  },
  { timestamps: true },
);

export const LicenceModel = mongoose.model<Licence>("Licence", licenceSchema);
