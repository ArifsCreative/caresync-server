import { z } from "zod";

export const idSchema = z.string("Something is missing.").regex(/^[a-f\d]{24}$/, "This link is not valid.");

export const phoneSchema = z
  .string("Enter your mobile number.")
  .transform((value) => value.replace(/[\s-]/g, "").replace(/^\+?88(?=01)/, ""))
  .pipe(z.string().regex(/^01[3-9]\d{8}$/, "Enter a Bangladeshi mobile number, such as 01712345678."));

export const bookingSchema = z.object({
  slotId: idSchema,
  symptoms: z
    .string("Describe your symptoms.")
    .trim()
    .min(10, "Write at least 10 characters, so the doctor can prepare.")
    .max(1000, "Use 1,000 characters or fewer."),
  phone: phoneSchema,
});

export type BookingInput = z.infer<typeof bookingSchema>;
