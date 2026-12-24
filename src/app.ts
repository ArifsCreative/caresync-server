import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { checkOrigin } from "./middleware/check-origin.js";
import { errorHandler, notFound } from "./middleware/error-handler.js";
import { requireAuth, requireRole } from "./middleware/require-auth.js";
import { requireDatabase } from "./middleware/require-database.js";
import { analyticsRouter } from "./modules/analytics/analytics.route.js";
import { adminRouter } from "./modules/admin/admin.route.js";
import { appointmentRouter } from "./modules/appointments/appointment.route.js";
import { assistantRouter } from "./modules/assistant/assistant.route.js";
import { authRouter } from "./modules/auth/auth.route.js";
import { clinicRouter } from "./modules/clinics/clinic.route.js";
import { departmentRouter } from "./modules/departments/department.route.js";
import { doctorRouter } from "./modules/doctors/doctor.route.js";
import { healthRouter } from "./modules/health/health.route.js";
import { operatorRouter } from "./modules/operator/operator.route.js";
import { paymentCallbackRouter } from "./modules/payments/payment-callback.route.js";
import { paymentRouter } from "./modules/payments/payment.route.js";
import { profileRouter } from "./modules/profile/profile.route.js";
import { reviewRouter } from "./modules/reviews/review.route.js";
import { savedRouter } from "./modules/saved/saved.route.js";
import { slotRouter } from "./modules/slots/slot.route.js";
import { supportRouter } from "./modules/support/support.route.js";

const app = express();

// One proxy (the website) sits in front of this API, so trust only the address it reports.
app.set("trust proxy", 1);

app.use(helmet());
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

// SSLCommerz sends these from its own website, so they come before the origin check.
// They trust nothing in the message: the payment is always confirmed with SSLCommerz itself.
app.use("/api/payments/callback", requireDatabase, paymentCallbackRouter);

app.use(checkOrigin);

app.get("/", (_req, res) => {
  res.json({ success: true, message: "CareSync API is running." });
});

app.use("/api/health", healthRouter);

// Answers below depend on who is asking or on slots that can go at any moment, so nothing may store them.
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use("/api/auth", requireDatabase, authRouter);
app.use("/api/admin", requireDatabase, adminRouter);
app.use("/api/analytics", requireDatabase, analyticsRouter);
app.use("/api/operator", requireDatabase, requireAuth, requireRole("operator"), operatorRouter);
app.use("/api/appointments", requireDatabase, requireAuth, requireRole("patient"), appointmentRouter);
app.use("/api/payments", requireDatabase, requireAuth, requireRole("patient"), paymentRouter);
app.use("/api/profile", requireDatabase, requireAuth, profileRouter);
app.use("/api/saved", requireDatabase, requireAuth, requireRole("patient"), savedRouter);
app.use("/api/support", requireDatabase, supportRouter);
app.use("/api/assistant", requireDatabase, requireAuth, assistantRouter);
app.use("/api/slots", requireDatabase, requireAuth, requireRole("operator"), slotRouter);

// Open to everyone. These only ever return approved doctors.
app.use("/api/departments", requireDatabase, departmentRouter);
app.use("/api/clinics", requireDatabase, clinicRouter);
app.use("/api/doctors", requireDatabase, doctorRouter);
app.use("/api/reviews", requireDatabase, reviewRouter);

app.use(notFound);
app.use(errorHandler);

// Vercel runs this default export. Locally, server.ts starts it on a port.
export default app;
