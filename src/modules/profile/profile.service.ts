import { z } from "zod";
import { consumeRateLimit } from "../../middleware/rate-limit.js";
import { AppError } from "../../utils/app-error.js";
import { detectImageType } from "../../utils/image-type.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import { doctorBioSchema } from "../operator/application.schema.js";
import { type UserDocument, UserModel } from "../users/user.model.js";
import { uploadToImgbb } from "./imgbb.js";
import type { ProfileInput } from "./profile.schema.js";

const findDoctor = (user: UserDocument) =>
  user.role === "operator" ? DoctorModel.findOne({ user: user._id }).select("bio name slug status").lean() : null;

export async function getProfile(user: UserDocument) {
  const doctor = await findDoctor(user);
  return {
    name: user.name,
    email: user.email,
    phone: user.phone ?? "",
    bio: doctor?.bio ?? user.bio ?? "",
    avatarUrl: user.avatarUrl ?? null,
    /** A doctor's name was checked against the licence, so it stays as it is. */
    nameLocked: doctor !== null,
    publicPage: doctor?.status === "approved" ? `/doctors/${doctor.slug}` : null,
  };
}

const profileRules = {
  doctor: z.object({ bio: doctorBioSchema }),
  other: z.object({ bio: z.string().max(600, "Use 600 characters or fewer.") }),
};

export async function updateProfile(user: UserDocument, input: ProfileInput): Promise<UserDocument> {
  const doctor = await findDoctor(user);
  const { bio } = (doctor ? profileRules.doctor : profileRules.other).parse(input);
  if (doctor && input.name !== user.name) {
    throw new AppError(409, "Your name was checked with your licence. Contact support to change it.");
  }

  const $set: Record<string, string> = { name: input.name };
  const $unset: Record<string, 1> = {};
  if (input.phone) $set.phone = input.phone;
  else $unset.phone = 1;
  if (!doctor) {
    if (bio) $set.bio = bio;
    else $unset.bio = 1;
  }
  const saved = await UserModel.findByIdAndUpdate(user._id, { $set, $unset }, { returnDocument: "after", runValidators: true });
  if (!saved) throw new AppError(404, "We could not find your account.");
  if (doctor) await DoctorModel.updateOne({ _id: doctor._id }, { bio }, { runValidators: true });
  return saved;
}

/** Counted before the photo is even read, so nobody can keep the server busy with large files. */
export const limitPhotoUploads = (user: UserDocument) =>
  consumeRateLimit({ key: `photo:${user.id}`, max: 10, windowMinutes: 60 });

async function setAvatar(user: UserDocument, avatarUrl: string | null): Promise<UserDocument> {
  const change = avatarUrl ? { $set: { avatarUrl } } : { $unset: { avatarUrl: 1 as const } };
  const saved = await UserModel.findByIdAndUpdate(user._id, change, { returnDocument: "after" });
  if (!saved) throw new AppError(404, "We could not find your account.");
  await DoctorModel.updateOne({ user: user._id }, change);
  return saved;
}

export async function savePhoto(user: UserDocument, body: unknown): Promise<UserDocument> {
  const type = Buffer.isBuffer(body) ? detectImageType(body) : null;
  if (!type) throw new AppError(400, "Choose a JPG, PNG or WebP photo.");
  return setAvatar(user, await uploadToImgbb(body as Buffer, type));
}

export const removePhoto = (user: UserDocument) => setAvatar(user, null);
