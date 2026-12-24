import { Router } from "express";
import { chatSchema } from "./assistant.schema.js";
import { answer } from "./assistant.service.js";

/** app.ts lets only logged-in people reach this. */
export const assistantRouter = Router();

assistantRouter.post("/", async (req, res) => {
  const { messages } = chatSchema.parse(req.body);
  res.json({ success: true, message: "OK", data: await answer(req.user!, messages) });
});
