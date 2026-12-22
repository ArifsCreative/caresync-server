import { z } from "zod";

export const nameSchema = z
  .string("Enter your name.")
  .trim()
  .min(2, "Enter your name.")
  .max(80, "Use 80 characters or fewer.");

export const emailSchema = z
  .string("Enter your email.")
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email("Enter a valid email address."));

export const passwordSchema = z
  .string("Enter a password.")
  .min(6, "Use at least 6 characters.")
  .max(128, "Use 128 characters or fewer.")
  .regex(/[A-Z]/, "Add an uppercase letter.")
  .regex(/[a-z]/, "Add a lowercase letter.");

/** Only these two can be chosen. An admin is created by the seed script and nowhere else. */
export const signupRoleSchema = z.enum(["patient", "operator"], "Choose patient or doctor.");

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  role: signupRoleSchema,
  avatarUrl: z
    .union([z.literal(""), z.url({ protocol: /^https$/, error: "Enter a link that starts with https://" }).max(500)])
    .optional()
    .transform((value) => value || undefined),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string("Enter your password.").min(1, "Enter your password.").max(128, "This password is too long."),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
