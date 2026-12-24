import { z } from "zod";
import { doctorStatuses } from "../doctors/doctor.model.js";

export const doctorListSchema = z.object({
  status: z.enum(doctorStatuses).default("pending"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const decisionSchema = z.discriminatedUnion(
  "decision",
  [
    z.object({ decision: z.literal("approve"), submittedAt: z.coerce.date() }),
    z.object({
      decision: z.literal("reject"),
      submittedAt: z.coerce.date(),
      reason: z
        .string("Tell the doctor what to fix.")
        .trim()
        .min(10, "Write at least 10 characters, so the doctor knows what to fix.")
        .max(500, "Use 500 characters or fewer."),
    }),
  ],
  "Choose approve or reject.",
);

export const verifiedSchema = z.object({ verified: z.boolean("Choose on or off.") });

export type DoctorListInput = z.infer<typeof doctorListSchema>;
export type DecisionInput = z.infer<typeof decisionSchema>;
