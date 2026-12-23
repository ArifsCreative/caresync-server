import { Router } from "express";
import { doctorSearchSchema } from "./doctor.schema.js";
import { getDoctor, searchDoctors } from "./doctor.service.js";

export const doctorRouter = Router();

doctorRouter.get("/", async (req, res) => {
  const search = doctorSearchSchema.parse(req.query);
  res.json({ success: true, message: "OK", data: await searchDoctors(search) });
});

doctorRouter.get("/:slug", async (req, res) => {
  res.json({ success: true, message: "OK", data: { doctor: await getDoctor(req.params.slug) } });
});
