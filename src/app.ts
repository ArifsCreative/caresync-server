import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import { errorHandler, notFound } from "./middleware/error-handler.js";
import { healthRouter } from "./modules/health/health.route.js";

const app = express();

app.use(helmet());
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.get("/", (_req, res) => {
  res.json({ success: true, message: "CareSync API is running." });
});

app.use("/api/health", healthRouter);

app.use(notFound);
app.use(errorHandler);

// Vercel runs this default export. Locally, server.ts starts it on a port.
export default app;
