import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { checkOrigin } from "./middleware/check-origin.js";
import { errorHandler, notFound } from "./middleware/error-handler.js";
import { requireDatabase } from "./middleware/require-database.js";
import { adminRouter } from "./modules/admin/admin.route.js";
import { authRouter } from "./modules/auth/auth.route.js";
import { healthRouter } from "./modules/health/health.route.js";

const app = express();

// One proxy (the website) sits in front of this API, so trust only the address it reports.
app.set("trust proxy", 1);

app.use(helmet());
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());
app.use(checkOrigin);

app.get("/", (_req, res) => {
  res.json({ success: true, message: "CareSync API is running." });
});

app.use("/api/health", healthRouter);

// Answers below depend on who is asking, so nothing may store them.
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
app.use("/api/auth", requireDatabase, authRouter);
app.use("/api/admin", requireDatabase, adminRouter);

app.use(notFound);
app.use(errorHandler);

// Vercel runs this default export. Locally, server.ts starts it on a port.
export default app;
