import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/require-auth.js";
import { getOverview } from "./admin.controller.js";
import { doctorReviewRouter } from "./doctor-review.route.js";

export const adminRouter = Router();

// Every admin route sits below this line, so none can be left open by accident.
adminRouter.use(requireAuth, requireRole("admin"));

adminRouter.get("/overview", getOverview);
adminRouter.use("/doctors", doctorReviewRouter);
