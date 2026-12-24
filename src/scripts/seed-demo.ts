import mongoose from "mongoose";
import { connectDatabase, explainConnectionError } from "../config/database.js";
import { ClinicModel } from "../modules/clinics/clinic.model.js";
import { DepartmentModel } from "../modules/departments/department.model.js";
import { DoctorModel } from "../modules/doctors/doctor.model.js";
import { ReviewModel } from "../modules/reviews/review.model.js";
import { refreshRating } from "../modules/reviews/review.service.js";
import { listTicks, SlotModel } from "../modules/slots/slot.model.js";
import { UserModel } from "../modules/users/user.model.js";
import { addDays, dhakaDate, fromDhaka } from "../utils/dhaka-time.js";
import { type DemoDoctor, doctors } from "./demo-data/doctors.js";
import { clinics, departments } from "./demo-data/places.js";
import { type Schedule, schedules } from "./demo-data/schedules.js";
import { seedDemoVisits } from "./seed-demo-visits.js";

const DAYS_OF_SLOTS = 60;
const MINUTE_MS = 60_000;

type Id = mongoose.Types.ObjectId;

function toSlug(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function findId(ids: Map<string, Id>, slug: string): Id {
  const id = ids.get(slug);
  if (!id) throw new Error(`The demo data mentions "${slug}", which does not exist.`);
  return id;
}

async function seedPlaces() {
  const options = { upsert: true, returnDocument: "after", runValidators: true } as const;
  const departmentIds = new Map<string, Id>();
  for (const [order, department] of departments.entries()) {
    const { _id } = await DepartmentModel.findOneAndUpdate(
      { slug: department.slug },
      { $setOnInsert: { ...department, order } }, // an admin may have edited it since
      options,
    );
    departmentIds.set(department.slug, _id);
  }
  const clinicIds = new Map<string, Id>();
  for (const clinic of clinics) {
    const { _id } = await ClinicModel.findOneAndUpdate({ slug: clinic.slug }, clinic, options);
    clinicIds.set(clinic.slug, _id);
  }
  return { departmentIds, clinicIds };
}

/** Writes one demo doctor and returns its id. */
async function seedDoctor(demo: DemoDoctor, index: number, department: Id, clinic: Id): Promise<Id> {
  const slug = toSlug(demo.name);
  const options = { upsert: true, returnDocument: "after", runValidators: true } as const;

  // These accounts have no password, so nobody can log in to them. Addresses ending in .example never exist.
  // The first doctor is the exception: seedDemoVisits turns that account into a test login with its own address.
  const known = index === 0 ? await DoctorModel.findOne({ slug }).select("user").lean() : null;
  const user = await UserModel.findOneAndUpdate(
    known ? { _id: known.user } : { email: `${slug}@caresync.example` },
    { $set: { name: demo.name }, $setOnInsert: { role: "operator", status: "active" } },
    options,
  );

  const sessions: Schedule["sessions"] = schedules[demo.schedule].sessions;
  const doctor = await DoctorModel.findOneAndUpdate(
    { user: user._id },
    {
      $set: {
        slug,
        name: demo.name,
        department,
        clinic,
        city: clinics.find((item) => item.slug === demo.clinic)?.city,
        qualifications: demo.qualifications,
        registrationNumber: `DEMO-${1001 + index}`,
        experienceYears: demo.experienceYears,
        languages: demo.languages ?? ["Bangla", "English"],
        bio: demo.bio,
        conditions: demo.conditions,
        modes: [...new Set(sessions.map(({ mode }) => mode))],
        fee: demo.fee,
      },
      $setOnInsert: { status: "approved", verified: true },
    },
    options,
  );
  return doctor._id;
}

function buildSlots(doctor: Id, clinic: Id, { name, fee, schedule }: DemoDoctor, today: string) {
  const { weekdays, slotMinutes, sessions }: Schedule = schedules[schedule];
  const slots = [];
  for (let offset = 0; offset < DAYS_OF_SLOTS; offset++) {
    const date = addDays(today, offset);
    if (!weekdays.includes(new Date(date).getUTCDay())) continue;
    for (const { from, to, mode } of sessions) {
      const end = fromDhaka(date, to).getTime();
      for (let start = fromDhaka(date, from).getTime(); start < end; start += slotMinutes * MINUTE_MS) {
        const startsAt = new Date(start);
        const endsAt = new Date(start + slotMinutes * MINUTE_MS);
        slots.push({
          doctor,
          doctorName: name,
          clinic,
          startsAt,
          endsAt,
          ticks: listTicks(startsAt, endsAt),
          mode,
          fee,
          status: "open" as const,
        });
      }
    }
  }
  return slots;
}

/**
 * Fills the site with demo departments, clinics, doctors, reviews and slots.
 * Safe to run again: it refreshes the demo records, adds slots for new days
 * and leaves bookings and every other account alone.
 */
async function seedDemo() {
  try {
    await connectDatabase();
  } catch (error) {
    throw new Error(`MongoDB is not connected. ${explainConnectionError(error)}`, { cause: error });
  }
  // The unique indexes must exist first, because they are what stops a second run from making copies.
  await Promise.all([UserModel, DepartmentModel, ClinicModel, DoctorModel, ReviewModel, SlotModel].map((m) => m.init()));

  const { departmentIds, clinicIds } = await seedPlaces();
  console.log(`Departments: ${departments.length}. Clinics: ${clinics.length}.`);

  const now = Date.now();
  const today = dhakaDate(new Date(now));
  const slots = [];
  const reviews = [];
  const doctorIds: Id[] = [];
  for (const [index, demo] of doctors.entries()) {
    const clinic = findId(clinicIds, demo.clinic);
    const id = await seedDoctor(demo, index, findId(departmentIds, demo.department), clinic);
    doctorIds.push(id);
    slots.push(...buildSlots(id, clinic, demo, today));
    reviews.push(
      ...demo.reviews.map(([patientName, rating, comment], position) => ({
        doctor: id,
        patientName,
        rating,
        comment,
        createdAt: new Date(now - (index + 1 + position * 25) * 24 * 60 * MINUTE_MS),
      })),
    );
  }
  console.log(`Doctors: ${doctors.length}.`);

  await ReviewModel.bulkWrite(
    reviews.map((review) => ({
      updateOne: {
        filter: { doctor: review.doctor, patientName: review.patientName },
        update: { $setOnInsert: review },
        upsert: true,
        timestamps: false, // keeps the review dates set above
      },
    })),
  );
  const { upsertedCount } = await SlotModel.bulkWrite(
    slots.map(({ doctorName, clinic, ticks, ...slot }) => ({
      updateOne: {
        filter: { doctor: slot.doctor, startsAt: slot.startsAt },
        // The first part also completes slots made by an older version of this script.
        update: { $set: { doctorName, clinic, ticks }, $setOnInsert: slot },
        upsert: true,
      },
    })),
  );
  console.log(`Reviews: ${reviews.length}. New open slots: ${upsertedCount}, up to ${addDays(today, DAYS_OF_SLOTS - 1)}.`);
  console.log(await seedDemoVisits(doctorIds[0]!));
  // Patients may have written reviews too, so the scores are counted from everything that is saved.
  await Promise.all(doctorIds.map(refreshRating));
  console.log("Demo data ready.");
}

try {
  await seedDemo();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
