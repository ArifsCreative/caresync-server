import { Router } from "express";
import { listFeaturedReviews } from "./review.service.js";

export const reviewRouter = Router();

reviewRouter.get("/featured", async (_req, res) => {
  res.json({ success: true, message: "OK", data: { reviews: await listFeaturedReviews() } });
});
