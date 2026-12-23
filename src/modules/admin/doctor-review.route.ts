import { Router } from "express";
import { sendLicence } from "../licences/licence.service.js";
import { decisionSchema, doctorListSchema, verifiedSchema } from "./doctor-review.schema.js";
import { decide, findDoctorAccount, getDoctorForReview, listDoctors, setVerified } from "./doctor-review.service.js";

/** admin.route.ts lets only admins reach these routes. */
export const doctorReviewRouter = Router();

doctorReviewRouter.get("/", async (req, res) => {
  res.json({ success: true, message: "OK", data: await listDoctors(doctorListSchema.parse(req.query)) });
});

doctorReviewRouter.get("/:id", async (req, res) => {
  res.json({ success: true, message: "OK", data: { doctor: await getDoctorForReview(req.params.id) } });
});

doctorReviewRouter.get("/:id/licence", async (req, res) => {
  await sendLicence(res, await findDoctorAccount(req.params.id));
});

doctorReviewRouter.patch("/:id/decision", async (req, res) => {
  res.json({ success: true, message: await decide(req.params.id, decisionSchema.parse(req.body)) });
});

doctorReviewRouter.patch("/:id/verified", async (req, res) => {
  const { verified } = verifiedSchema.parse(req.body);
  res.json({ success: true, message: await setVerified(req.params.id, verified) });
});
