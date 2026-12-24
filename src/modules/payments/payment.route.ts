import { Router } from "express";
import { z } from "zod";
import { idSchema } from "../appointments/appointment.schema.js";
import { getOwnAppointment } from "../appointments/patient-appointment.service.js";
import { listOwnPayments, recheckPayments, startPayment } from "./payment.service.js";

/** app.ts lets only logged-in patients reach these routes. */
export const paymentRouter = Router();

const bodySchema = z.object({ appointmentId: idSchema });

paymentRouter.get("/", async (req, res) => {
  res.json({ success: true, message: "OK", data: { payments: await listOwnPayments(req.user!._id) } });
});

paymentRouter.post("/start", async (req, res) => {
  const { appointmentId } = bodySchema.parse(req.body);
  const url = await startPayment(req.user!, appointmentId);
  res.status(201).json({ success: true, message: "Opening the payment page.", data: { url } });
});

paymentRouter.post("/check", async (req, res) => {
  const { appointmentId } = bodySchema.parse(req.body);
  await recheckPayments(req.user!._id, appointmentId);
  const appointment = await getOwnAppointment(req.user!._id, appointmentId);
  res.json({ success: true, message: "OK", data: { appointment } });
});
