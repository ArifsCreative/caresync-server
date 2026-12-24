import express, { Router } from "express";
import { consumeRateLimit } from "../../middleware/rate-limit.js";
import { AppError } from "../../utils/app-error.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import { queueRouter } from "../appointments/queue.route.js";
import { licenceTypes } from "../licences/licence.model.js";
import { saveLicence, sendLicence } from "../licences/licence.service.js";
import { applicationSchema } from "./application.schema.js";
import { getApplication, submitApplication } from "./application.service.js";

/** app.ts lets only logged-in doctors reach these routes. */
export const operatorRouter = Router();

operatorRouter.use("/queue", queueRouter);

operatorRouter.get("/application", async (req, res) => {
  res.json({ success: true, message: "OK", data: { application: await getApplication(req.user!) } });
});

operatorRouter.post("/application", async (req, res) => {
  await submitApplication(req.user!, applicationSchema.parse(req.body));
  res.status(201).json({ success: true, message: "Your application is with our team." });
});

operatorRouter.put(
  "/licence",
  async (req, _res, next) => {
    const { _id } = req.user!;
    await consumeRateLimit({ key: `licence:${_id}`, max: 20, windowMinutes: 60 });
    // Once an admin is looking at the image, or has approved it, it must stay as it is.
    const doctor = await DoctorModel.findOne({ user: _id }).select("status").lean();
    if (doctor && doctor.status !== "rejected") throw new AppError(409, "You have already applied.");
    next();
  },
  express.raw({ type: [...licenceTypes], limit: "1mb" }),
  async (req, res) => {
    await saveLicence(req.user!._id, req.body);
    res.json({ success: true, message: "Your licence image is saved." });
  },
);

operatorRouter.get("/licence", (req, res) => sendLicence(res, req.user!._id));
