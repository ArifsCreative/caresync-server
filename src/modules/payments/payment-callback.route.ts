import express, { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { type CallbackKind, handleCallback } from "./payment.service.js";

/** SSLCommerz calls these. The patient's browser brings the first three, without a login cookie. */
export const paymentCallbackRouter = Router();

const messageSchema = z.object({
  tran_id: z.string().regex(/^CS[A-F\d]{24}$/),
  val_id: z
    .string()
    .regex(/^[\w-]{1,80}$/)
    .optional()
    .catch(undefined),
});

paymentCallbackRouter.use(express.urlencoded({ extended: false, limit: "50kb" }));

for (const kind of ["success", "fail", "cancel"] satisfies CallbackKind[]) {
  // The documentation does not promise a method, so both a form post and a plain link work.
  paymentCallbackRouter.all(`/${kind}`, async (req, res) => {
    const message = messageSchema.safeParse({ ...req.query, ...(req.body as object | undefined) });
    let appointment: string | null = null;
    if (message.success) {
      appointment = await handleCallback(kind, message.data.tran_id, message.data.val_id).catch((error: unknown) => {
        // The result page checks again, so the patient does not need to see an error here.
        console.error("A payment callback failed:", error instanceof Error ? error.message : "unknown reason");
        return null;
      });
    }
    // The page reads the true state from the database. Its address decides nothing.
    const query = appointment ? `?booking=${appointment}` : "";
    res.redirect(303, `${env.CLIENT_ORIGIN}/payment/${kind}${query}`);
  });
}

paymentCallbackRouter.post("/ipn", async (req, res) => {
  const message = messageSchema.safeParse(req.body);
  // An error status makes SSLCommerz's message count as undelivered. Unknown messages are simply ignored.
  if (message.success) await handleCallback("ipn", message.data.tran_id, message.data.val_id);
  res.json({ success: true, message: "Received." });
});
