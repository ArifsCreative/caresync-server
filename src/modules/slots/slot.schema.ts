import { z } from "zod";
import { addDays, dhakaDate, fromDhaka } from "../../utils/dhaka-time.js";
import { feeSchema } from "../operator/application.schema.js";
import { TICK_MINUTES, visitModes } from "./slot.model.js";

/** The Day Strip on the website runs over these hours. */
const OPENS = "09:00";
const CLOSES = "21:00";
const MAX_DAYS_AHEAD = 90;
const MAX_VISITS = 24;

export const dateSchema = z.iso.date("Choose a date.");

const time = (message: string) =>
  z
    .string(message)
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, message)
    .refine((value) => Number(value.slice(3)) % TICK_MINUTES === 0, `Use steps of ${TICK_MINUTES} minutes.`)
    .refine((value) => value >= OPENS && value <= CLOSES, "Choose a time between 9:00 am and 9:00 pm.");

const minutesBetween = (start: Date, end: Date) => (end.getTime() - start.getTime()) / 60_000;

const fields = z.object({
  date: dateSchema,
  start: time("Choose a start time."),
  end: time("Choose an end time."),
  fee: feeSchema,
  mode: z.enum(visitModes, "Choose online or in person."),
});

type Issue = { path: string[]; message: string };

function findProblem({ date, start, end }: z.infer<typeof fields>, visitMinutes?: number): Issue | null {
  const [startsAt, endsAt] = [fromDhaka(date, start), fromDhaka(date, end)];
  const length = minutesBetween(startsAt, endsAt);
  const now = new Date();
  if (startsAt <= now) return { path: ["start"], message: "Choose a time in the future." };
  if (date > addDays(dhakaDate(now), MAX_DAYS_AHEAD)) {
    return { path: ["date"], message: `Choose a date in the next ${MAX_DAYS_AHEAD} days.` };
  }
  if (length <= 0) return { path: ["end"], message: "The end must be after the start." };
  if (visitMinutes === undefined) {
    return length < 10 || length > 180
      ? { path: ["end"], message: "A slot can last from 10 minutes to 3 hours." }
      : null;
  }
  if (length % visitMinutes !== 0) {
    return { path: ["visitMinutes"], message: `This time does not divide into ${visitMinutes}-minute visits.` };
  }
  return length / visitMinutes > MAX_VISITS
    ? { path: ["visitMinutes"], message: `Add ${MAX_VISITS} visits or fewer at once.` }
    : null;
}

export const editSlotSchema = fields.check((context) => {
  const problem = findProblem(context.value);
  if (problem) context.issues.push({ code: "custom", input: context.value, ...problem });
});

export const createSlotsSchema = fields
  .extend({
    /** Cuts a longer time into visits of this length. Left out, the whole time is one slot. */
    visitMinutes: z
      .union([z.literal(""), z.coerce.number().pipe(z.literal([15, 20, 30, 45, 60]))], "Choose a visit length.")
      .optional()
      .transform((value) => value || undefined),
  })
  .check((context) => {
    const problem = findProblem(context.value, context.value.visitMinutes);
    if (problem) context.issues.push({ code: "custom", input: context.value, ...problem });
  });

export type EditSlotInput = z.infer<typeof editSlotSchema>;
export type CreateSlotsInput = z.infer<typeof createSlotsSchema>;
