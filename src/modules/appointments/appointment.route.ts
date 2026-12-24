import { Router } from "express";
import { reviewSchema } from "../reviews/review.schema.js";
import { addReview } from "../reviews/review.service.js";
import { bookingSchema, idSchema } from "./appointment.schema.js";
import { createAppointment } from "./appointment.service.js";
import { createInvoice } from "./invoice.service.js";
import { cancelAppointment, getOwnAppointment, listOwnAppointments } from "./patient-appointment.service.js";

/** app.ts lets only logged-in patients reach these routes. */
export const appointmentRouter = Router();

appointmentRouter.get("/", async (req, res) => {
  res.json({ success: true, message: "OK", data: { appointments: await listOwnAppointments(req.user!._id) } });
});

appointmentRouter.post("/", async (req, res) => {
  const id = await createAppointment(req.user!._id, bookingSchema.parse(req.body));
  res.status(201).json({ success: true, message: "Your slot is held for 20 minutes.", data: { id } });
});

appointmentRouter.get("/:id", async (req, res) => {
  const appointment = await getOwnAppointment(req.user!._id, idSchema.parse(req.params.id));
  res.json({ success: true, message: "OK", data: { appointment } });
});

appointmentRouter.get("/:id/invoice", async (req, res) => {
  const { file, name } = await createInvoice(req.user!, idSchema.parse(req.params.id));
  res.attachment(name).type("application/pdf").send(file);
});

appointmentRouter.post("/:id/cancel", async (req, res) => {
  await cancelAppointment(req.user!._id, idSchema.parse(req.params.id));
  res.json({ success: true, message: "Booking cancelled. The slot is open again." });
});

appointmentRouter.post("/:id/review", async (req, res) => {
  await addReview(req.user!, idSchema.parse(req.params.id), reviewSchema.parse(req.body));
  res.status(201).json({ success: true, message: "Thank you. Your review is on the doctor's page." });
});
