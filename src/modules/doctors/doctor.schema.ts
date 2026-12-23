import { z } from "zod";
import { visitModes } from "../slots/slot.model.js";

export const doctorSorts = ["rating", "fee-low", "fee-high", "experience", "name"] as const;

const fee = z.coerce.number("Enter a number.").int("Enter a whole number.").min(0, "Enter 0 or more.").max(500_000);

/** Only plain text and numbers get through, so a query operator can never reach MongoDB. */
export const doctorSearchSchema = z
  .object({
    q: z.string().trim().max(80, "Use 80 characters or fewer.").optional(),
    department: z.string().trim().max(60).optional(),
    city: z.string().trim().max(60).optional(),
    mode: z.enum(visitModes).optional(),
    minFee: fee.optional(),
    maxFee: fee.optional(),
    verified: z.literal("true").optional(),
    sort: z.enum(doctorSorts).default("rating"),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(24).default(8),
  })
  .refine(({ minFee, maxFee }) => minFee === undefined || maxFee === undefined || minFee <= maxFee, {
    path: ["maxFee"],
    message: "The highest fee must not be below the lowest fee.",
  });

export type DoctorSearch = z.infer<typeof doctorSearchSchema>;
