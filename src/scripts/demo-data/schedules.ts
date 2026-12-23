import type { VisitMode } from "../../modules/slots/slot.model.js";

export interface Session {
  from: string;
  to: string;
  mode: VisitMode;
}

export interface Schedule {
  /** 0 is Sunday. */
  weekdays: number[];
  slotMinutes: number;
  sessions: Session[];
}

/** Working weeks that demo doctors share. Friday is the weekend in Bangladesh, so few of them work then. */
export const schedules = {
  evenings: {
    weekdays: [0, 1, 2, 3, 4],
    slotMinutes: 30,
    sessions: [
      { from: "17:00", to: "18:30", mode: "in-person" },
      { from: "19:00", to: "20:30", mode: "in-person" },
    ],
  },
  splitDay: {
    weekdays: [6, 0, 2, 4],
    slotMinutes: 30,
    sessions: [
      { from: "10:00", to: "11:30", mode: "online" },
      { from: "16:00", to: "18:00", mode: "in-person" },
    ],
  },
  mornings: {
    weekdays: [6, 0, 1, 2, 3],
    slotMinutes: 30,
    sessions: [
      { from: "09:00", to: "11:00", mode: "in-person" },
      { from: "12:00", to: "13:00", mode: "in-person" },
    ],
  },
  online: {
    weekdays: [5, 6, 1, 3, 4],
    slotMinutes: 30,
    sessions: [
      { from: "11:00", to: "12:30", mode: "online" },
      { from: "20:00", to: "21:00", mode: "online" },
    ],
  },
  longVisits: {
    weekdays: [6, 1, 2, 4],
    slotMinutes: 60,
    sessions: [
      { from: "10:00", to: "12:00", mode: "in-person" },
      { from: "15:00", to: "17:00", mode: "in-person" },
      { from: "19:00", to: "20:00", mode: "online" },
    ],
  },
} satisfies Record<string, Schedule>;
