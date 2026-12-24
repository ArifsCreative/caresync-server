import { Router } from "express";
import { requireAuth, requireRole } from "../../middleware/require-auth.js";
import { idSchema } from "../appointments/appointment.schema.js";
import {
  accountStatusSchema,
  bookingListSchema,
  departmentSchema,
  paymentListSchema,
  roleSchema,
  settleSchema,
  ticketListSchema,
  userListSchema,
} from "./admin.schema.js";
import { cancelPaidVisit, listBookings } from "./booking-admin.service.js";
import { addDepartment, editDepartment, removeDepartment } from "./department-admin.service.js";
import { doctorReviewRouter } from "./doctor-review.route.js";
import { getOverview } from "./overview.service.js";
import { listTransactions, settlePayment } from "./payment-admin.service.js";
import { ticketUpdateSchema } from "../support/ticket.schema.js";
import { listTickets, updateTicket } from "./ticket-admin.service.js";
import { listUsers, setAccountStatus, setRole } from "./user-admin.service.js";

export const adminRouter = Router();

// Every admin route sits below this line, so none can be left open by accident.
adminRouter.use(requireAuth, requireRole("admin"));

adminRouter.get("/overview", async (_req, res) => {
  res.json({ success: true, message: "OK", data: await getOverview() });
});
adminRouter.use("/doctors", doctorReviewRouter);

adminRouter.get("/users", async (req, res) => {
  res.json({ success: true, message: "OK", data: await listUsers(userListSchema.parse(req.query)) });
});
adminRouter.patch("/users/:id/role", async (req, res) => {
  const { role } = roleSchema.parse(req.body);
  res.json({ success: true, message: await setRole(req.user!, idSchema.parse(req.params.id), role) });
});
adminRouter.patch("/users/:id/status", async (req, res) => {
  const { status } = accountStatusSchema.parse(req.body);
  res.json({ success: true, message: await setAccountStatus(req.user!, idSchema.parse(req.params.id), status) });
});

adminRouter.get("/bookings", async (req, res) => {
  res.json({ success: true, message: "OK", data: await listBookings(bookingListSchema.parse(req.query)) });
});
adminRouter.post("/bookings/:id/cancel", async (req, res) => {
  res.json({ success: true, message: await cancelPaidVisit(idSchema.parse(req.params.id)) });
});

adminRouter.get("/payments", async (req, res) => {
  res.json({ success: true, message: "OK", data: await listTransactions(paymentListSchema.parse(req.query)) });
});
adminRouter.patch("/payments/:id", async (req, res) => {
  const input = settleSchema.parse(req.body);
  res.json({ success: true, message: await settlePayment(req.user!, idSchema.parse(req.params.id), input) });
});

adminRouter.get("/tickets", async (req, res) => {
  res.json({ success: true, message: "OK", data: await listTickets(ticketListSchema.parse(req.query)) });
});
adminRouter.patch("/tickets/:id", async (req, res) => {
  const update = ticketUpdateSchema.parse(req.body);
  res.json({ success: true, message: await updateTicket(idSchema.parse(req.params.id), update) });
});

adminRouter.post("/departments", async (req, res) => {
  res.status(201).json({ success: true, message: await addDepartment(departmentSchema.parse(req.body)) });
});
adminRouter.put("/departments/:slug", async (req, res) => {
  res.json({ success: true, message: await editDepartment(req.params.slug, departmentSchema.parse(req.body)) });
});
adminRouter.delete("/departments/:slug", async (req, res) => {
  res.json({ success: true, message: await removeDepartment(req.params.slug) });
});
