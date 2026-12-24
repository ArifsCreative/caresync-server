import express, { Router } from "express";
import { imageTypes } from "../../utils/image-type.js";
import { toPublicUser } from "../users/user.model.js";
import { profileSchema } from "./profile.schema.js";
import { getProfile, limitPhotoUploads, removePhoto, savePhoto, updateProfile } from "./profile.service.js";

/** app.ts lets only logged-in people reach these routes. Each one works on that person's own account. */
export const profileRouter = Router();

profileRouter.get("/", async (req, res) => {
  res.json({ success: true, message: "OK", data: { profile: await getProfile(req.user!) } });
});

profileRouter.put("/", async (req, res) => {
  const user = await updateProfile(req.user!, profileSchema.parse(req.body));
  res.json({ success: true, message: "Your profile is saved.", data: { user: toPublicUser(user) } });
});

profileRouter.put(
  "/photo",
  async (req, _res, next) => {
    await limitPhotoUploads(req.user!);
    next();
  },
  express.raw({ type: [...imageTypes], limit: "1mb" }),
  async (req, res) => {
    const user = await savePhoto(req.user!, req.body);
    res.json({ success: true, message: "Your new photo is saved.", data: { user: toPublicUser(user) } });
  },
);

profileRouter.delete("/photo", async (req, res) => {
  const user = await removePhoto(req.user!);
  res.json({ success: true, message: "Your photo is removed.", data: { user: toPublicUser(user) } });
});
