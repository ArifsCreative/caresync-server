import mongoose from "mongoose";
import request from "supertest";
import { beforeAll, expect, it } from "vitest";
import app from "../src/app.js";
import { ClinicModel } from "../src/modules/clinics/clinic.model.js";
import { DepartmentModel } from "../src/modules/departments/department.model.js";
import { type Doctor, DoctorModel } from "../src/modules/doctors/doctor.model.js";
import { ReviewModel } from "../src/modules/reviews/review.model.js";
import { SlotModel } from "../src/modules/slots/slot.model.js";
import { addDays, dhakaDate, fromDhaka } from "../src/utils/dhaka-time.js";
import { describeWithDatabase } from "./helpers.js";

interface Card {
  slug: string;
  fee: number;
}

async function search(query: Record<string, string | number>) {
  const res = await request(app).get("/api/doctors").query(query);
  expect(res.status).toBe(200);
  const data = res.body.data as { doctors: Card[]; total: number; pages: number };
  return { ...data, slugs: data.doctors.map(({ slug }) => slug) };
}

describeWithDatabase("doctor search", () => {
  const tomorrow = addDays(dhakaDate(new Date()), 1);

  beforeAll(async () => {
    const [heart, skin] = await DepartmentModel.create([
      { slug: "cardiology", name: "Cardiology", specialist: "Cardiologist", description: "Heart", conditions: ["Chest pain"] },
      { slug: "dermatology", name: "Dermatology", specialist: "Dermatologist", description: "Skin", conditions: ["Acne"] },
    ]);
    const clinic = await ClinicModel.create({
      slug: "test-clinic",
      name: "Test Clinic",
      city: "Dhaka",
      address: "Road 1",
      description: "A clinic",
    });

    const make = (slug: string, fields: Partial<Doctor>) => ({
      slug,
      user: new mongoose.Types.ObjectId(),
      name: `Dr. ${slug}`,
      department: heart!._id,
      clinic: clinic._id,
      city: "Dhaka",
      qualifications: "MBBS",
      registrationNumber: `TEST-${slug}`,
      experienceYears: 5,
      bio: "A doctor",
      fee: 1000,
      status: "approved" as const,
      verified: true,
      ...fields,
    });
    const [alpha] = await DoctorModel.create([
      make("alpha", { fee: 500, rating: 4.5, modes: ["online"], conditions: ["Heart failure"] }),
      make("bravo", { fee: 1000, rating: 5, city: "Sylhet", modes: ["in-person"] }),
      make("charlie", { fee: 1500, rating: 4, department: skin!._id }),
      make("delta", { fee: 2000, rating: 4, department: skin!._id, city: "Sylhet", verified: false }),
      make("pending", { fee: 100, rating: 5, status: "pending" }),
      make("rejected", { fee: 100, rating: 5, status: "rejected" }),
    ]);

    const slot = (time: string, status: "open" | "booked", day = tomorrow) => ({
      doctor: alpha!._id,
      startsAt: fromDhaka(day, time),
      endsAt: new Date(fromDhaka(day, time).getTime() + 30 * 60_000),
      mode: "online" as const,
      fee: 500,
      status,
    });
    await SlotModel.create([
      slot("10:00", "booked"),
      slot("10:30", "booked"),
      slot("09:00", "open", addDays(tomorrow, 1)),
      slot("23:30", "booked", addDays(tomorrow, 1)),
      slot("09:00", "open", addDays(tomorrow, 20)),
    ]);
    await ReviewModel.create({ doctor: alpha!._id, patientName: "Kamal Uddin", rating: 5, comment: "Helpful." });
  });

  it("lists approved doctors only, best rated first", async () => {
    const result = await search({});
    expect(result.slugs.slice(0, 2)).toEqual(["bravo", "alpha"]);
    expect(result.slugs).toHaveLength(4);
  });

  it("combines department, city and fee filters", async () => {
    expect((await search({ department: "dermatology" })).total).toBe(2);
    expect((await search({ department: "dermatology", city: "Sylhet" })).slugs).toEqual(["delta"]);
    expect((await search({ department: "dermatology", city: "Sylhet", maxFee: 1500 })).total).toBe(0);
    expect((await search({ minFee: 1000, maxFee: 1500, sort: "fee-low" })).slugs).toEqual(["bravo", "charlie"]);
    expect((await search({ department: "unknown" })).total).toBe(0);
    expect((await search({ mode: "online" })).slugs).toEqual(["alpha"]);
    expect((await search({ verified: "true" })).total).toBe(3);
  });

  it("finds doctors by name, condition, specialty and city words", async () => {
    expect((await search({ q: "charlie" })).slugs).toEqual(["charlie"]);
    expect((await search({ q: "HEART failure" })).slugs).toEqual(["alpha"]);
    expect((await search({ q: "acne" })).total).toBe(2);
    expect((await search({ q: "Cardiologist in Sylhet" })).slugs).toEqual(["bravo"]);
    expect((await search({ q: "acne kidney" })).total).toBe(0);
  });

  it("treats special characters as plain text", async () => {
    expect((await search({ q: ".*" })).total).toBe(0);
    expect((await search({ q: "(a+)+$[" })).total).toBe(0);
  });

  it("sorts and pages without repeating or losing anyone", async () => {
    const first = await search({ sort: "rating", limit: 3, page: 1 });
    const second = await search({ sort: "rating", limit: 3, page: 2 });
    expect(first.pages).toBe(2);
    expect(new Set([...first.slugs, ...second.slugs]).size).toBe(4);
    expect((await search({ sort: "fee-high" })).doctors.map(({ fee }) => fee)).toEqual([2000, 1500, 1000, 500]);
    expect((await search({ page: 99 })).doctors).toEqual([]);
  });

  it.each(["minFee=abc", "minFee=900&maxFee=100", "sort=password", "limit=500", "page=0", "q=a&q=b", `q=${"x".repeat(81)}`])(
    "rejects the bad search %s",
    async (query) => {
      expect((await request(app).get(`/api/doctors?${query}`)).status).toBe(400);
    },
  );

  it("never runs a query operator from the address bar", async () => {
    const res = await request(app).get("/api/doctors?department[$ne]=x&status=pending");
    expect(res.body.data?.total ?? 4).toBe(4);
    expect(JSON.stringify(res.body)).not.toContain('"slug":"pending"');
  });

  it("shows the first day that has an open slot, in Dhaka time", async () => {
    const res = await request(app).get("/api/doctors").query({ q: "alpha" });
    const [card] = res.body.data.doctors;
    expect(card.nextDay.date).toBe(addDays(tomorrow, 1));
    expect(card.nextDay.slots.map((s: { start: string; open: boolean }) => [s.start, s.open])).toEqual([
      ["09:00", true],
      ["23:30", false],
    ]);
    expect(card).not.toHaveProperty("user");
  });

  it("returns a public profile with a week of slots and shortened patient names", async () => {
    const res = await request(app).get("/api/doctors/alpha");
    expect(res.status).toBe(200);
    const { doctor } = res.body.data;
    expect(doctor.week).toHaveLength(2);
    expect(doctor.reviews[0].patient).toBe("Kamal U.");
    expect(doctor).not.toHaveProperty("user");
    expect(doctor).not.toHaveProperty("status");
  });

  it("hides doctors who are not approved", async () => {
    expect((await request(app).get("/api/doctors/pending")).status).toBe(404);
    expect((await request(app).get("/api/doctors/rejected")).status).toBe(404);
    expect((await request(app).get("/api/doctors/nobody")).status).toBe(404);
  });

  it("counts approved doctors for departments and clinics", async () => {
    const departments = await request(app).get("/api/departments");
    expect(departments.body.data.departments.map((d: { doctorCount: number }) => d.doctorCount)).toEqual([2, 2]);
    const clinics = await request(app).get("/api/clinics");
    expect(clinics.body.data.clinics[0].doctorCount).toBe(4);
  });

  it("features five-star reviews", async () => {
    const res = await request(app).get("/api/reviews/featured");
    expect(res.body.data.reviews).toHaveLength(1);
    expect(res.body.data.reviews[0].doctor.slug).toBe("alpha");
  });

  it("does not let a doctor start two slots at the same moment", async () => {
    const existing = await SlotModel.findOne().lean();
    const { doctor, startsAt, endsAt } = existing!;
    await expect(SlotModel.create({ doctor, startsAt, endsAt, mode: "online", fee: 500 })).rejects.toThrow(/E11000/);
  });
});
