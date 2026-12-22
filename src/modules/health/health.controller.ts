import type { RequestHandler } from "express";
import { isDatabaseReachable } from "./health.service.js";

export const getHealth: RequestHandler = async (_req, res) => {
  const reachable = await isDatabaseReachable();
  res.set("Cache-Control", "no-store");
  res.status(reachable ? 200 : 503).json({
    success: reachable,
    message: reachable ? "CareSync API is healthy." : "The database is not reachable.",
    data: { api: "up", database: reachable ? "up" : "down" },
  });
};
