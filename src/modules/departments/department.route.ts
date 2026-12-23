import { Router } from "express";
import { listDepartments } from "./department.service.js";

export const departmentRouter = Router();

departmentRouter.get("/", async (_req, res) => {
  res.json({ success: true, message: "OK", data: { departments: await listDepartments() } });
});
