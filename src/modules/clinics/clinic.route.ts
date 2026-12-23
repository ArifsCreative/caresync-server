import { Router } from "express";
import { listClinics } from "./clinic.service.js";

export const clinicRouter = Router();

clinicRouter.get("/", async (_req, res) => {
  res.json({ success: true, message: "OK", data: { clinics: await listClinics() } });
});
