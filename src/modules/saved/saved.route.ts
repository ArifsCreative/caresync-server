import { Router } from "express";
import { listSavedDoctors, listSavedSlugs, removeSavedDoctor, saveDoctor } from "./saved.service.js";

/** app.ts lets only logged-in patients reach these routes. Each one works on that patient's own list. */
export const savedRouter = Router();

savedRouter.get("/", async (req, res) => {
  res.json({ success: true, message: "OK", data: { doctors: await listSavedDoctors(req.user!._id) } });
});

savedRouter.get("/slugs", async (req, res) => {
  res.json({ success: true, message: "OK", data: { slugs: await listSavedSlugs(req.user!._id) } });
});

savedRouter.put("/:slug", async (req, res) => {
  await saveDoctor(req.user!._id, req.params.slug);
  res.json({ success: true, message: "Doctor saved." });
});

savedRouter.delete("/:slug", async (req, res) => {
  await removeSavedDoctor(req.user!._id, req.params.slug);
  res.json({ success: true, message: "Doctor removed from your saved list." });
});
