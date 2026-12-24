import { z } from "zod";

export const visitActions = ["arrived", "missed", "undo", "start", "complete"] as const;
export type VisitAction = (typeof visitActions)[number];
export const actionSchema = z.object({ action: z.enum(visitActions, "Choose what happened.") });

const required = (max: number, message: string) =>
  z.string(message).trim().min(1, message).max(max, `Use ${max} characters or fewer.`);
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use ${max} characters or fewer.`)
    .optional()
    .transform((value) => value || undefined);

export const recordSchema = z.object({
  diagnosis: required(300, "Write the diagnosis."),
  medicines: z
    .array(
      z.object({
        name: required(80, "Write the medicine."),
        dose: required(60, "Write the dose."),
        duration: required(40, "Write how long."),
        instruction: optional(120),
      }),
    )
    .max(15, "Add 15 medicines or fewer."),
  advice: optional(1000),
  notes: optional(3000),
});

export type RecordInput = z.infer<typeof recordSchema>;
