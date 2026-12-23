import type { RequestHandler } from "express";
import { countUsersByRole } from "./admin.service.js";
import { countDoctorsByStatus } from "./doctor-review.service.js";

export const getOverview: RequestHandler = async (_req, res) => {
  const [users, doctors] = await Promise.all([countUsersByRole(), countDoctorsByStatus()]);
  res.json({ success: true, message: "OK", data: { users, doctors } });
};
