import { Router } from "express";
import { bookingSchema, idSchema } from "./appointment.schema.js";
import { createAppointment, getOwnAppointment } from "./appointment.service.js";

/** app.ts lets only logged-in patients reach these routes. */
export const appointmentRouter = Router();

appointmentRouter.post("/", async (req, res) => {
  const id = await createAppointment(req.user!._id, bookingSchema.parse(req.body));
  res.status(201).json({ success: true, message: "Your slot is held for 20 minutes.", data: { id } });
});

appointmentRouter.get("/:id", async (req, res) => {
  const appointment = await getOwnAppointment(req.user!._id, idSchema.parse(req.params.id));
  res.json({ success: true, message: "OK", data: { appointment } });
});
