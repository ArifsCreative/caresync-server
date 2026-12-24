import type { Response } from "express";
import type mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { detectImageType } from "../../utils/image-type.js";
import { LicenceModel } from "./licence.model.js";

export async function saveLicence(user: mongoose.Types.ObjectId, body: unknown): Promise<void> {
  const contentType = Buffer.isBuffer(body) ? detectImageType(body) : null;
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
