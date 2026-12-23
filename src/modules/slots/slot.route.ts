import { Router } from "express";
import { createSlots, editSlot, listOwnSlots, removeSlot } from "./own-slot.service.js";
import { createSlotsSchema, dateSchema, editSlotSchema } from "./slot.schema.js";

/** app.ts lets only logged-in doctors reach these routes. */
export const slotRouter = Router();

slotRouter.get("/", async (req, res) => {
  const from = dateSchema.optional().parse(req.query.from);
  res.json({ success: true, message: "OK", data: { slots: await listOwnSlots(req.user!._id, from) } });
});

slotRouter.post("/", async (req, res) => {
  const count = await createSlots(req.user!._id, createSlotsSchema.parse(req.body));
  res.status(201).json({ success: true, message: count === 1 ? "Slot added." : `${count} slots added.` });
});

slotRouter.patch("/:id", async (req, res) => {
  await editSlot(req.user!._id, req.params.id, editSlotSchema.parse(req.body));
  res.json({ success: true, message: "Slot updated." });
});

slotRouter.delete("/:id", async (req, res) => {
  await removeSlot(req.user!._id, req.params.id);
  res.json({ success: true, message: "Slot removed." });
});
