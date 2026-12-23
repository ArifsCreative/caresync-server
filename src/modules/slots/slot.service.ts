import type mongoose from "mongoose";
import { addDays, DHAKA_OFFSET, dhakaDate, dhakaTime, fromDhaka } from "../../utils/dhaka-time.js";
import { isFree, SlotModel, type Slot } from "./slot.model.js";

/** How many days ahead the public pages look. */
export const DAYS_AHEAD = 7;

type StoredSlot = Pick<Slot, "startsAt" | "endsAt" | "mode" | "fee" | "status" | "heldUntil"> & { _id: mongoose.Types.ObjectId };

interface StoredDay {
  _id: { doctor: mongoose.Types.ObjectId; date: string };
  slots: StoredSlot[];
}

export interface DoctorDay {
  /** YYYY-MM-DD in Dhaka. */
  date: string;
  slots: { id: string; start: string; end: string; mode: Slot["mode"]; fee: number; open: boolean }[];
}

/** Every day with slots in the coming week, for each doctor, in date order. */
export async function getComingDays(doctorIds: mongoose.Types.ObjectId[]): Promise<Map<string, DoctorDay[]>> {
  const now = new Date();
  const today = dhakaDate(now);

  const rows = await SlotModel.aggregate<StoredDay>([
    {
      $match: {
        doctor: { $in: doctorIds },
        startsAt: { $gte: fromDhaka(today), $lt: fromDhaka(addDays(today, DAYS_AHEAD)) },
      },
    },
    { $sort: { startsAt: 1 } },
    {
      $group: {
        _id: {
          doctor: "$doctor",
          date: { $dateToString: { date: "$startsAt", format: "%Y-%m-%d", timezone: DHAKA_OFFSET } },
        },
        slots: {
          $push: {
            _id: "$_id",
            startsAt: "$startsAt",
            endsAt: "$endsAt",
            mode: "$mode",
            fee: "$fee",
            status: "$status",
            heldUntil: "$heldUntil",
          },
        },
      },
    },
    { $sort: { "_id.date": 1 } },
  ]);

  const days = new Map<string, DoctorDay[]>();
  for (const { _id, slots } of rows) {
    const key = String(_id.doctor);
    const day: DoctorDay = {
      date: _id.date,
      slots: slots.map((slot) => ({
        id: String(slot._id),
        start: dhakaTime(slot.startsAt),
        end: dhakaTime(slot.endsAt),
        mode: slot.mode,
        fee: slot.fee,
        open: isFree(slot, now) && slot.startsAt > now,
      })),
    };
    days.set(key, [...(days.get(key) ?? []), day]);
  }
  return days;
}

export function hasOpenSlot(day: DoctorDay): boolean {
  return day.slots.some((slot) => slot.open);
}
