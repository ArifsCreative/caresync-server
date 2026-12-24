import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/require-auth.js";
import { getOperatorAnalytics } from "./operator-analytics.service.js";

export const analyticsRouter = Router();

analyticsRouter.get("/operator", requireAuth, requireRole("operator"), async (req, res) => {
  res.json({ success: true, message: "OK", data: await getOperatorAnalytics(req.user!._id) });
});
