import type { RequestHandler } from "express";
import { countUsersByRole } from "./admin.service.js";

export const getOverview: RequestHandler = async (_req, res) => {
  res.json({ success: true, message: "OK", data: { users: await countUsersByRole() } });
};
