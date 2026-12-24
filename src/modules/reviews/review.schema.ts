import { z } from "zod";

export const reviewSchema = z.object({
  rating: z.coerce.number("Choose from 1 to 5 stars.").int().min(1, "Choose from 1 to 5 stars.").max(5),
  comment: z
    .string("Write a few words about the visit.")
    .trim()
    .min(10, "Write at least 10 characters.")
    .max(600, "Use 600 characters or fewer."),
});

export type ReviewInput = z.infer<typeof reviewSchema>;
