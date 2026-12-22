import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";

const app = express();

app.use(helmet());
app.use(express.json({ limit: "100kb" }));
app.use(cookieParser());

app.get("/", (_req, res) => {
  res.json({ success: true, message: "CareSync API is running." });
});

// Vercel runs this default export. Locally, server.ts starts it on a port.
export default app;
