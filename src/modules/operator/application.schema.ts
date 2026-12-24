import { z } from "zod";

const text = (message: string, max: number) =>
  z.string(message).trim().min(1, message).max(max, `Use ${max} characters or fewer.`);

export const doctorLanguages = ["Bangla", "English", "Hindi", "Urdu", "Sylheti", "Chittagonian"] as const;

export const feeSchema = z.coerce
  .number("Enter the fee as a number.")
  .int("Enter a whole number.")
  .min(10, "The lowest fee is 10 taka.")
  .max(500_000, "The highest fee is 500,000 taka.");

export const doctorBioSchema = z
  .string("Tell patients about your work.")
  .trim()
  .min(60, "Write at least 60 characters.")
  .max(1200, "Use 1,200 characters or fewer.");

export const applicationSchema = z.object({
  department: text("Choose a department.", 60),
  clinic: text("Choose a clinic.", 60),
  qualifications: text("Enter your qualifications.", 160),
  registrationNumber: text("Enter your registration number.", 40).regex(
    /^[A-Za-z0-9][A-Za-z0-9 ./-]{2,}$/,
    "Use at least 3 letters or numbers.",
  ),
  experienceYears: z.coerce
    .number("Enter the number of years.")
    .int("Enter a whole number.")
    .min(0, "Enter 0 or more.")
    .max(70, "Enter 70 or fewer."),
  fee: feeSchema,
  bio: doctorBioSchema,
  languages: z.array(z.enum(doctorLanguages)).min(1, "Choose at least one language."),
  conditions: z.array(z.string().max(60)).min(1, "Choose at least one condition.").max(12),
});

export type ApplicationInput = z.infer<typeof applicationSchema>;
