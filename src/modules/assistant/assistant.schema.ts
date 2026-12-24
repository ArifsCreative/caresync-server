import { z } from "zod";

/** The website keeps the conversation and sends the recent part each time. The server stores none of it. */
const messageSchema = z.discriminatedUnion("role", [
  z.object({
    role: z.literal("user"),
    text: z.string("Write a message.").trim().min(2, "Write a message.").max(600, "Use 600 characters or fewer."),
  }),
  z.object({ role: z.literal("assistant"), text: z.string().trim().min(1).max(1500) }),
]);

export const chatSchema = z.object({
  messages: z
    .array(messageSchema)
    .min(1, "Write a message.")
    .max(12, "Please start a new conversation.")
    .refine((messages) => messages[0]?.role === "user" && messages.at(-1)?.role === "user", "Write a message."),
});

export type ChatMessage = z.infer<typeof messageSchema>;
