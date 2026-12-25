import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { addDays, dhakaDate, dhakaTime, fromDhaka } from "../../utils/dhaka-time.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import { freeFilter, isFree, listTicks, type Slot, SlotModel } from "./slot.model.js";
import type { CreateSlotsInput, EditSlotInput } from "./slot.schema.js";
import { DAYS_AHEAD } from "./slot.service.js";

const OVERLAP = "This overlaps a slot you already have. Choose another time.";

type Id = mongoose.Types.ObjectId;

/** Who the slot belongs to comes from the login, never from the form. */
async function findOwnDoctor(user: Id) {
  const doctor = await DoctorModel.findOne({ user }).select("name clinic status").lean();
  if (doctor?.status !== "approved") {
    throw new AppError(403, "You can open slots after our team approves your profile.");
  }
  return doctor;
}

function toSlotId(id: string): Id {
  if (!mongoose.isValidObjectId(id)) throw new AppError(404, "We could not find this slot.");
  return new mongoose.Types.ObjectId(id);
}

async function assertFree(doctor: Id, startsAt: Date, endsAt: Date, except?: Id) {
  const overlap = await SlotModel.exists({
    doctor,
    startsAt: mongoose.trusted({ $lt: endsAt }),
    endsAt: mongoose.trusted({ $gt: startsAt }),
    ...(except && { _id: mongoose.trusted({ $ne: except }) }),
  });
  if (overlap) throw new AppError(409, OVERLAP);
}

const isDuplicate = (error: unknown) => error instanceof mongoose.mongo.MongoServerError && error.code === 11000;

/** The doctor's slots for one week, including booked and past ones. */
export async function listOwnSlots(user: Id, from = dhakaDate(new Date())) {
  const doctor = await findOwnDoctor(user);
  const slots = await SlotModel.find({
    doctor: doctor._id,
    startsAt: mongoose.trusted({ $gte: fromDhaka(from), $lt: fromDhaka(addDays(from, DAYS_AHEAD)) }),
  })
    .sort({ startsAt: 1 })
    .lean();

  const now = new Date();
  return slots.map((slot) => ({
    id: String(slot._id),
    date: dhakaDate(slot.startsAt),
    start: dhakaTime(slot.startsAt),
    end: dhakaTime(slot.endsAt),
    mode: slot.mode,
    fee: slot.fee,
    status: isFree(slot, now) ? "open" : slot.status,
    past: slot.startsAt <= now,
  }));
}

/** The visit types on the doctor's page follow the slots ahead. With none left, the last known types stay. */
async function refreshModes(doctor: Id): Promise<void> {
  const modes = await SlotModel.distinct("mode", { doctor, startsAt: mongoose.trusted({ $gt: new Date() }) });
  if (modes.length > 0) await DoctorModel.updateOne({ _id: doctor }, { modes });
}

/** Adds one slot, or a row of equal visits. Either all of them are saved or none. */
export async function createSlots(user: Id, input: CreateSlotsInput): Promise<number> {
  const doctor = await findOwnDoctor(user);
  const startsAt = fromDhaka(input.date, input.start);
  const endsAt = fromDhaka(input.date, input.end);
  await assertFree(doctor._id, startsAt, endsAt);

  const step = input.visitMinutes ? input.visitMinutes * 60_000 : endsAt.getTime() - startsAt.getTime();
  const slots: (Slot & { _id: Id })[] = [];
  for (let time = startsAt.getTime(); time < endsAt.getTime(); time += step) {
    const [start, end] = [new Date(time), new Date(time + step)];
    slots.push({
      _id: new mongoose.Types.ObjectId(),
      doctor: doctor._id,
      doctorName: doctor.name,
      clinic: doctor.clinic,
      startsAt: start,
      endsAt: end,
      ticks: listTicks(start, end),
      mode: input.mode,
      fee: input.fee,
      status: "open",
    });
  }

  await SlotModel.init(); // the index that refuses overlaps must exist before the first slot does
  try {
    await SlotModel.insertMany(slots);
  } catch (error) {
    // Another request took part of this time a moment ago, so take back the visits that were saved.
    await SlotModel.deleteMany({ _id: mongoose.trusted({ $in: slots.map(({ _id }) => _id) }), status: "open" });
    throw isDuplicate(error) ? new AppError(409, OVERLAP) : error;
  }
  await refreshModes(doctor._id);
  return slots.length;
}

export async function editSlot(user: Id, slotId: string, input: EditSlotInput): Promise<void> {
  const doctor = await findOwnDoctor(user);
  const _id = toSlotId(slotId);
  const startsAt = fromDhaka(input.date, input.start);
  const endsAt = fromDhaka(input.date, input.end);
  await assertFree(doctor._id, startsAt, endsAt, _id);

  try {
    // The filter also checks the owner and that nobody has booked the slot in the meantime.
    const { matchedCount } = await SlotModel.updateOne(
      { _id, doctor: doctor._id, ...freeFilter() },
      {
        $set: { startsAt, endsAt, ticks: listTicks(startsAt, endsAt), mode: input.mode, fee: input.fee, status: "open" },
        // Forgets a patient whose hold ran out, because they agreed to the old time and fee.
        $unset: { heldUntil: 1, appointment: 1 },
      },
      { runValidators: true },
    );
    if (matchedCount === 0) await explainMissing(doctor._id, _id);
  } catch (error) {
    throw isDuplicate(error) ? new AppError(409, OVERLAP) : error;
  }
  await refreshModes(doctor._id);
}

export async function removeSlot(user: Id, slotId: string): Promise<void> {
  const doctor = await findOwnDoctor(user);
  const _id = toSlotId(slotId);
  const { deletedCount } = await SlotModel.deleteOne({ _id, doctor: doctor._id, ...freeFilter() });
  if (deletedCount === 0) await explainMissing(doctor._id, _id);
  await refreshModes(doctor._id);
}

async function explainMissing(doctor: Id, _id: Id): Promise<never> {
  // Another doctor's slot gets the same answer as one that does not exist.
  if (await SlotModel.exists({ _id, doctor })) {
    throw new AppError(409, "A patient has booked this slot or is paying for it, so it cannot change.");
  }
  throw new AppError(404, "We could not find this slot.");
}
