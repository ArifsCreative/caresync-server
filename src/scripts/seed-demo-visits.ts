import type mongoose from "mongoose";
import { type Appointment, AppointmentModel } from "../modules/appointments/appointment.model.js";
import { DoctorModel } from "../modules/doctors/doctor.model.js";
import { PaymentModel } from "../modules/payments/payment.model.js";
import { ReviewModel } from "../modules/reviews/review.model.js";
import { listTicks, type Slot, SlotModel } from "../modules/slots/slot.model.js";
import { UserModel } from "../modules/users/user.model.js";
import { addDays, dhakaDate, fromDhaka } from "../utils/dhaka-time.js";
import { hashPassword } from "../utils/password.js";
import { comingVisit, demoLogins, pastVisits } from "./demo-data/visits.js";

type Id = mongoose.Types.ObjectId;
type VisitSlot = Pick<Slot, "doctor" | "doctorName" | "clinic" | "startsAt" | "endsAt" | "mode" | "fee"> & { _id: Id };

const DAY_MS = 24 * 60 * 60_000;

/** Gives the first demo doctor a password and an address that is easy to type. */
async function openDoctorLogin(user: Id): Promise<void> {
  const { email, password } = demoLogins.doctor;
  if (await UserModel.exists({ email, role: "admin" })) throw new Error(`${email} belongs to an admin account.`);
  const other = await UserModel.findOne({ email }).select("_id").lean();
  if (other && !other._id.equals(user)) {
    throw new Error(`Someone registered ${email} before, so the demo doctor cannot use it. Suspend or rename that account.`);
  }
  await UserModel.updateOne({ _id: user }, { email, passwordHash: await hashPassword(password) });
}

async function openPatientLogin(): Promise<Id> {
  const { name, email, password, phone } = demoLogins.patient;
  const account = await UserModel.findOne({ email }).select("role").lean();
  if (account && account.role !== "patient") throw new Error(`${email} belongs to an account that is not a patient.`);
  const user = await UserModel.findOneAndUpdate(
    { email },
    { $set: { name, phone, passwordHash: await hashPassword(password) }, $setOnInsert: { role: "patient", status: "active" } },
    { upsert: true, returnDocument: "after", runValidators: true },
  );
  return user._id;
}

/** Saves a paid booking. The payment says "Sample payment", so nobody takes it for a real one. */
async function addPaidVisit(patient: Id, transactionId: string, slot: VisitSlot, paidAt: Date, visit: Partial<Appointment>) {
  const { doctor, doctorName, clinic, startsAt, endsAt, mode, fee } = slot;
  const appointment = new AppointmentModel({
    patient,
    doctor,
    doctorName,
    clinic,
    slot: slot._id,
    startsAt,
    endsAt,
    mode,
    fee,
    phone: demoLogins.patient.phone,
    paymentStatus: "paid",
    createdAt: paidAt,
    ...visit,
  });
  const payment = await PaymentModel.create({
    transactionId,
    appointment: appointment._id,
    patient,
    doctor,
    amount: fee,
    status: "paid",
    method: "Sample payment",
    paidAt,
    createdAt: paidAt,
  });
  appointment.payment = payment._id;
  await appointment.save();
  await SlotModel.updateOne({ _id: slot._id }, { status: "booked", appointment: appointment._id });
  return appointment._id;
}

async function addPastVisits(patient: Id, doctor: Id): Promise<number> {
  const profile = await DoctorModel.findById(doctor).orFail();
  let added = 0;
  for (const [index, { daysAgo, symptoms, record, review }] of pastVisits.entries()) {
    const transactionId = `DEMO-${index + 1}`;
    if (await PaymentModel.exists({ transactionId })) continue;

    const startsAt = fromDhaka(addDays(dhakaDate(new Date()), -daysAgo), "17:30");
    const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
    const slot = await SlotModel.findOneAndUpdate(
      { doctor, startsAt },
      {
        $setOnInsert: {
          doctorName: profile.name,
          clinic: profile.clinic,
          endsAt,
          ticks: listTicks(startsAt, endsAt),
          mode: "in-person",
          fee: profile.fee,
        },
      },
      { upsert: true, returnDocument: "after" },
    );
    const appointment = await addPaidVisit(patient, transactionId, slot, new Date(startsAt.getTime() - 2 * DAY_MS), {
      symptoms,
      status: "completed",
      attendance: "arrived",
      record: { ...record, issuedAt: endsAt },
      completedAt: endsAt,
    });
    if (review) {
      await ReviewModel.create({
        ...review,
        doctor,
        appointment,
        patientName: demoLogins.patient.name,
        createdAt: new Date(endsAt.getTime() + DAY_MS),
      });
    }
    added++;
  }
  return added;
}

/** Keeps one visit ahead, so the patient's list and the doctor's queue are never empty. */
async function addComingVisit(patient: Id, doctor: Id): Promise<number> {
  const now = new Date();
  const coming = await AppointmentModel.findOne({ patient, doctor, status: "confirmed" }).sort({ startsAt: -1 }).lean();
  if (coming && coming.startsAt > now) return 0;

  const tomorrow = fromDhaka(addDays(dhakaDate(now), 1));
  const slots = await SlotModel.find({ doctor, status: "open" }).sort({ startsAt: 1 }).lean();
  const slot = slots.find(({ startsAt }) => startsAt >= tomorrow);
  if (!slot) return 0;
  await addPaidVisit(patient, `DEMO-${dhakaDate(slot.startsAt)}`, slot, now, { ...comingVisit, status: "confirmed" });
  return 1;
}

/** Opens the two test logins and gives them visits to look at. Running it again resets both passwords. */
export async function seedDemoVisits(doctor: Id): Promise<string> {
  await Promise.all([AppointmentModel, PaymentModel].map((model) => model.init()));
  const { user } = await DoctorModel.findById(doctor).select("user").orFail();
  await openDoctorLogin(user);
  const patient = await openPatientLogin();
  const added = (await addPastVisits(patient, doctor)) + (await addComingVisit(patient, doctor));
  return `Test logins: ${demoLogins.doctor.email} and ${demoLogins.patient.email}. New sample visits: ${added}.`;
}
