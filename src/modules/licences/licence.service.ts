import type { Response } from "express";
import type mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { LicenceModel, type LicenceType } from "./licence.model.js";

/** Looks at the first bytes, because the type a browser sends can be anything. */
function detectType(image: Buffer): LicenceType | null {
  if (image.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return "image/jpeg";
  if (image.subarray(0, 8).equals(Buffer.from("\x89PNG\r\n\x1a\n", "latin1"))) return "image/png";
  if (image.toString("latin1", 0, 4) === "RIFF" && image.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

export async function saveLicence(user: mongoose.Types.ObjectId, body: unknown): Promise<void> {
  const contentType = Buffer.isBuffer(body) ? detectType(body) : null;
  if (!contentType) throw new AppError(400, "Choose a JPG, PNG or WebP image of the licence.");
  await LicenceModel.findOneAndUpdate({ user }, { contentType, image: body as Buffer }, { upsert: true });
}

export async function hasLicence(user: mongoose.Types.ObjectId): Promise<boolean> {
  return (await LicenceModel.exists({ user })) !== null;
}

export async function sendLicence(res: Response, user: mongoose.Types.ObjectId): Promise<void> {
  const licence = await LicenceModel.findOne({ user });
  if (!licence) throw new AppError(404, "There is no licence image for this doctor.");
  res.type(licence.contentType).set("Content-Disposition", "inline").send(licence.image);
}
