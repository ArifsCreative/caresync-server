import { z } from "zod";
import { emailSchema, nameSchema } from "../auth/auth.schema.js";

export const ticketSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  subject: z
    .string("Enter a subject.")
    .trim()
    .min(3, "Enter a subject.")
    .max(120, "Use 120 characters or fewer."),
  message: z
    .string("Write your message.")
    .trim()
    .min(20, "Write at least 20 characters, so we can help.")
    .max(2000, "Use 2,000 characters or fewer."),
  /** Hidden on the page. People leave it empty and spam programs fill it in. */
  website: z.string().max(500).optional(),
});

export const ticketUpdateSchema = z.discriminatedUnion(
  "action",
  [
    z.object({
      action: z.literal("reply"),
      reply: z
        .string("Write a reply.")
        .trim()
        .min(10, "Write at least 10 characters.")
        .max(2000, "Use 2,000 characters or fewer."),
    }),
    z.object({ action: z.literal("close") }),
    z.object({ action: z.literal("reopen") }),
  ],
  "Choose reply, close or reopen.",
);

export type TicketInput = z.infer<typeof ticketSchema>;
export type TicketUpdate = z.infer<typeof ticketUpdateSchema>;
