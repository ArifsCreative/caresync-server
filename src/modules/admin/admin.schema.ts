import { z } from "zod";
import { appointmentStatuses } from "../appointments/appointment.model.js";
import { paymentStatuses } from "../payments/payment.model.js";
import { ticketStatuses } from "../support/ticket.model.js";
import { userRoles } from "../users/user.model.js";

export const PAGE_SIZE = 15;

/** What every admin list understands. An empty search box counts as no search. */
const listSchema = z.object({
  q: z.string().trim().max(80, "Use 80 characters or fewer.").default(""),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const userListSchema = listSchema.extend({
  role: z.enum(userRoles).optional(),
  status: z.enum(["active", "suspended"]).optional(),
});
export const bookingListSchema = listSchema.extend({ status: z.enum(appointmentStatuses).optional() });
export const paymentListSchema = listSchema.extend({ status: z.enum(paymentStatuses).optional() });
export const ticketListSchema = listSchema.extend({ status: z.enum(ticketStatuses).optional() });

export const roleSchema = z.object({ role: z.enum(userRoles, "Choose a role from the list.") });
export const accountStatusSchema = z.object({ status: z.enum(["active", "suspended"], "Choose active or suspended.") });

export const settleSchema = z.discriminatedUnion(
  "action",
  [
    z.object({ action: z.literal("accept") }),
    z.object({
      action: z.literal("refunded"),
      reference: z
        .string("Enter the refund reference.")
        .trim()
        .min(4, "Enter the refund reference from SSLCommerz.")
        .max(80, "Use 80 characters or fewer."),
    }),
  ],
  "Choose accept or refunded.",
);

const line = (max: number, message: string) =>
  z.string(message).trim().min(3, message).max(max, `Use ${max} characters or fewer.`);

export const departmentSchema = z.object({
  name: line(60, "Enter the department's name."),
  specialist: line(60, "Enter what its doctors are called, such as Cardiologist."),
  description: z
    .string("Describe the department.")
    .trim()
    .min(20, "Write at least 20 characters.")
    .max(300, "Use 300 characters or fewer."),
  conditions: z
    .array(line(50, "Write each condition with at least 3 characters."))
    .min(1, "Add at least one condition.")
    .max(20, "Add 20 conditions or fewer.")
    .transform((items) => [...new Map(items.map((item) => [item.toLowerCase(), item])).values()]),
});

export type UserListInput = z.infer<typeof userListSchema>;
export type BookingListInput = z.infer<typeof bookingListSchema>;
export type PaymentListInput = z.infer<typeof paymentListSchema>;
export type TicketListInput = z.infer<typeof ticketListSchema>;
export type SettleInput = z.infer<typeof settleSchema>;
export type DepartmentInput = z.infer<typeof departmentSchema>;
