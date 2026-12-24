import { z } from "zod";
import { phoneSchema } from "../appointments/appointment.schema.js";
import { nameSchema } from "../auth/auth.schema.js";

export const profileSchema = z.object({
  name: nameSchema,
  phone: z.union([z.literal(""), phoneSchema]),
  // A listed doctor's text follows stricter rules, which the service adds.
  bio: z.string("Write a short text or leave it empty.").trim().max(1200, "Use 1,200 characters or fewer."),
});

export type ProfileInput = z.infer<typeof profileSchema>;
