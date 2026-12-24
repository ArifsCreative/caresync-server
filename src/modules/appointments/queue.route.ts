import { Router } from "express";
import { dateSchema } from "../slots/slot.schema.js";
import { idSchema } from "./appointment.schema.js";
import { actionSchema, recordSchema, type VisitAction } from "./queue.schema.js";
import { getVisit, listQueue, moveVisit, saveRecord } from "./queue.service.js";

/** Part of /api/operator, which only logged-in doctors can reach. */
export const queueRouter = Router();

const messages: Record<VisitAction, string> = {
  arrived: "Patient checked in.",
  missed: "Marked as missed.",
  undo: "Attendance cleared.",
  start: "Visit started.",
  complete: "Visit completed.",
};

queueRouter.get("/", async (req, res) => {
  const date = dateSchema.optional().parse(req.query.date);
  res.json({ success: true, message: "OK", data: await listQueue(req.user!._id, date) });
});

queueRouter.get("/:id", async (req, res) => {
  const visit = await getVisit(req.user!._id, idSchema.parse(req.params.id));
  res.json({ success: true, message: "OK", data: { visit } });
});

queueRouter.patch("/:id", async (req, res) => {
  const { action } = actionSchema.parse(req.body);
  await moveVisit(req.user!._id, idSchema.parse(req.params.id), action);
  res.json({ success: true, message: messages[action] });
});

queueRouter.put("/:id/record", async (req, res) => {
  await saveRecord(req.user!._id, idSchema.parse(req.params.id), recordSchema.parse(req.body));
  res.json({ success: true, message: "Saved. The patient can read it now." });
});
