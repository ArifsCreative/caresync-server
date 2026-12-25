import request from "supertest";
import { beforeAll, expect, it } from "vitest";
import app from "../src/app.js";
import { ClinicModel } from "../src/modules/clinics/clinic.model.js";
import { DepartmentModel } from "../src/modules/departments/department.model.js";
import { DoctorModel } from "../src/modules/doctors/doctor.model.js";
import { SlotModel } from "../src/modules/slots/slot.model.js";
import { addDays, dhakaDate } from "../src/utils/dhaka-time.js";
import { describeWithDatabase, loginAs } from "./helpers.js";

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const application = {
  department: "cardiology",
  clinic: "test-clinic",
  qualifications: "MBBS",
  registrationNumber: "DEMO-9001",
  experienceYears: 8,
  fee: 900,
  bio: "I see adults with chest pain and blood pressure that is hard to control.",
  languages: ["Bangla"],
  conditions: ["Chest pain"],
};
const day = (offset: number) => addDays(dhakaDate(new Date()), offset);
const slot = (extra = {}) => ({ date: day(2), start: "10:00", end: "10:30", fee: 900, mode: "online", ...extra });

describeWithDatabase("doctor applications and slots", () => {
  const cookies = {} as Record<"karim" | "salma" | "patient" | "admin", string>;
  let doctorId = "";

  const call = (method: "get" | "post" | "patch" | "delete" | "put", path: string, cookie = "") =>
    request(app)[method](`/api${path}`).set("Cookie", cookie);
  const sendLicence = (cookie: string, body = jpeg) =>
    call("put", "/operator/licence", cookie).set("Content-Type", "image/jpeg").send(body);
  const pendingDoctor = async () => {
    const res = await call("get", "/admin/doctors", cookies.admin);
    return res.body.data.doctors[0] as { id: string; submittedAt: string };
  };
  const decide = async (body: object) => {
    const { id, submittedAt } = await pendingDoctor();
    return call("patch", `/admin/doctors/${id}/decision`, cookies.admin).send({ submittedAt, ...body });
  };
  const mySlots = async (cookie = cookies.karim) =>
    (await call("get", "/slots", cookie)).body.data.slots as { id: string; start: string; end: string; fee: number }[];

  beforeAll(async () => {
    cookies.karim = await loginAs("operator", "Karim Ali");
    cookies.salma = await loginAs("operator", "Dr. Salma Noor");
    cookies.patient = await loginAs("patient");
    cookies.admin = await loginAs("admin");
    await DepartmentModel.create({
      slug: "cardiology",
      name: "Cardiology",
      specialist: "Cardiologist",
      description: "Heart",
      conditions: ["Chest pain"],
    });
    await ClinicModel.create({ slug: "test-clinic", name: "Test", city: "Dhaka", address: "Road 1", description: "A" });
  });

  it("answers 401 without a login and 403 to other roles", async () => {
    for (const path of ["/slots", "/operator/application", "/operator/licence", "/admin/doctors"]) {
      expect((await call("get", path)).status).toBe(401);
      expect((await call("get", path, cookies.patient)).status).toBe(403);
    }
    expect((await call("post", "/slots", cookies.admin).send(slot())).status).toBe(403);
    expect((await call("get", "/admin/doctors", cookies.karim)).status).toBe(403);
  });

  it("refuses slots before the doctor is approved", async () => {
    expect((await call("post", "/slots", cookies.karim).send(slot())).status).toBe(403);
  });

  it("needs a real licence image", async () => {
    expect((await call("post", "/operator/application", cookies.karim).send(application)).status).toBe(400);
    expect((await sendLicence(cookies.karim, Buffer.from("<script>alert(1)</script>"))).status).toBe(400);
    expect((await sendLicence(cookies.karim, Buffer.alloc(1_100_000, 1))).status).toBe(413);
    expect((await sendLicence(cookies.karim)).status).toBe(200);
  });

  it("checks every field and ignores a status sent by the doctor", async () => {
    const post = (body: object) => call("post", "/operator/application", cookies.karim).send(body);
    const bad = await post({ ...application, fee: 5, bio: "Short", languages: [] });
    expect(bad.body.errors.map((e: { field: string }) => e.field).sort()).toEqual(["bio", "fee", "languages"]);
    expect((await post({ ...application, conditions: ["Acne"] })).status).toBe(400);
    expect((await post({ ...application, clinic: "nowhere" })).status).toBe(400);

    expect((await post({ ...application, status: "approved", verified: true, rating: 5 })).status).toBe(201);
    const mine = await call("get", "/operator/application", cookies.karim);
    expect(mine.body.data.application).toMatchObject({ status: "pending", verified: false, name: "Dr. Karim Ali" });
    expect((await request(app).get("/api/doctors")).body.data.total).toBe(0);
  });

  it("locks the application and licence while an admin reviews them", async () => {
    expect((await call("post", "/operator/application", cookies.karim).send(application)).status).toBe(409);
    expect((await sendLicence(cookies.karim)).status).toBe(409);
    expect((await call("post", "/slots", cookies.karim).send(slot())).status).toBe(403);
  });

  it("shows the licence to the admin only", async () => {
    doctorId = (await pendingDoctor()).id;
    const res = await call("get", `/admin/doctors/${doctorId}/licence`, cookies.admin);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toBe("image/jpeg");
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(Buffer.compare(res.body, jpeg)).toBe(0);
    expect((await call("get", `/admin/doctors/${doctorId}/licence`, cookies.salma)).status).toBe(403);
    expect((await call("get", "/operator/licence", cookies.salma)).status).toBe(404);
  });

  it("rejects with a reason, and lets the doctor try again", async () => {
    expect((await decide({ decision: "reject", reason: "No" })).status).toBe(400);
    const { submittedAt } = await pendingDoctor();
    expect((await decide({ decision: "reject", reason: "The image is too dark to read." })).status).toBe(200);
    const mine = await call("get", "/operator/application", cookies.karim);
    expect(mine.body.data.application.rejectionReason).toBe("The image is too dark to read.");

    expect((await sendLicence(cookies.karim)).status).toBe(200);
    expect((await call("post", "/operator/application", cookies.karim).send(application)).status).toBe(201);
    // An admin who still has the first version open cannot approve the second one by mistake.
    const stale = await call("patch", `/admin/doctors/${doctorId}/decision`, cookies.admin).send({
      decision: "approve",
      submittedAt,
    });
    expect(stale.status).toBe(409);
  });

  it("refuses a registration number that is already used", async () => {
    await sendLicence(cookies.salma);
    const res = await call("post", "/operator/application", cookies.salma).send(application);
    expect(res.status).toBe(409);
    expect(res.body.message).toContain("registration number");
  });

  it("approves a doctor, who then appears in the search", async () => {
    expect((await decide({ decision: "approve" })).status).toBe(200);
    const { doctors } = (await request(app).get("/api/doctors")).body.data;
    expect(doctors).toHaveLength(1);
    expect(doctors[0]).toMatchObject({ slug: "dr-karim-ali", verified: true, city: "Dhaka" });
    const off = await call("patch", `/admin/doctors/${doctorId}/verified`, cookies.admin).send({ verified: false });
    expect(off.status).toBe(200);
    expect((await request(app).get("/api/doctors?verified=true")).body.data.total).toBe(0);
  });

  it("handles a doctor saved before applications had a date", async () => {
    await DoctorModel.collection.updateOne({ slug: "dr-karim-ali" }, { $unset: { submittedAt: "" } });
    const row = (await call("get", "/admin/doctors?status=approved", cookies.admin)).body.data.doctors[0];
    expect(Number.isNaN(Date.parse(row.submittedAt))).toBe(false);
    const send = (body: object) =>
      call("patch", `/admin/doctors/${row.id}/decision`, cookies.admin).send({ submittedAt: row.submittedAt, ...body });
    expect((await send({ decision: "reject", reason: "Checking an old record." })).status).toBe(200);
    expect((await send({ decision: "approve" })).status).toBe(200);
  });

  it("adds a slot with the doctor and clinic taken from the login", async () => {
    const res = await call("post", "/slots", cookies.karim).send(slot({ doctor: "x", doctorName: "Someone else" }));
    expect(res.status).toBe(201);
    const saved = await SlotModel.findOne().lean();
    expect(saved?.doctorName).toBe("Dr. Karim Ali");
    expect(String(saved?.doctor)).toBe(doctorId);
    expect(saved?.clinic).toBeDefined();
    expect((await request(app).get("/api/doctors/dr-karim-ali")).body.data.doctor.week).toHaveLength(1);
  });

  it.each([
    ["the same time", "10:00", "10:30"],
    ["a time inside", "10:10", "10:20"],
    ["a time around it", "09:30", "11:00"],
    ["the end only", "10:25", "11:00"],
  ])("rejects an overlap with %s", async (_name, start, end) => {
    expect((await call("post", "/slots", cookies.karim).send(slot({ start, end }))).status).toBe(409);
  });

  it("allows slots that only touch", async () => {
    expect((await call("post", "/slots", cookies.karim).send(slot({ start: "10:30", end: "11:00" }))).status).toBe(201);
  });

  it("lets only one of many overlapping requests win", async () => {
    const starts = ["15:00", "15:05", "15:10", "15:15", "15:20", "15:25"];
    const results = await Promise.all(
      starts.map((start) => call("post", "/slots", cookies.karim).send(slot({ start, end: "15:45" }))),
    );
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
  });

  it("splits a longer time into visits, all or nothing", async () => {
    const res = await call("post", "/slots", cookies.karim).send(
      slot({ date: day(3), start: "17:00", end: "19:00", visitMinutes: "30" }),
    );
    expect(res.body.message).toBe("4 slots added.");
    const before = await SlotModel.countDocuments();
    const clash = await call("post", "/slots", cookies.karim).send(
      slot({ date: day(3), start: "16:00", end: "18:00", visitMinutes: 30 }),
    );
    expect(clash.status).toBe(409);
    expect(await SlotModel.countDocuments()).toBe(before);
  });

  it.each([
    ["yesterday", { date: day(-1) }],
    ["too far ahead", { date: day(120) }],
    ["an impossible date", { date: "2026-02-31" }],
    ["an end before the start", { start: "11:00", end: "10:00" }],
    ["night time", { start: "22:00", end: "22:30" }],
    ["odd minutes", { start: "10:03" }],
    ["a five-hour slot", { start: "12:00", end: "17:00" }],
    ["visits that do not fit", { start: "12:00", end: "12:50", visitMinutes: 20 }],
    ["a tiny fee", { fee: 1 }],
    ["an unknown mode", { mode: "phone" }],
  ])("refuses %s", async (_name, extra) => {
    expect((await call("post", "/slots", cookies.karim).send(slot(extra))).status).toBe(400);
  });

  it("edits a slot, but not onto another one", async () => {
    const [first, second] = await mySlots();
    const edit = (body: object) => call("patch", `/slots/${first!.id}`, cookies.karim).send(body);
    expect((await edit(slot({ start: second!.start, end: second!.end }))).status).toBe(409);
    expect((await edit(slot({ start: "09:45", end: "10:30", fee: 1200 }))).status).toBe(200);
    expect((await mySlots())[0]).toMatchObject({ start: "09:45", end: "10:30", fee: 1200 });
  });

  it("keeps booked slots and other doctors' slots out of reach", async () => {
    const [first] = await mySlots();
    await DoctorModel.create({
      ...(await DoctorModel.findById(doctorId).lean()),
      _id: undefined,
      user: (await call("get", "/auth/session", cookies.salma)).body.data.user.id,
      slug: "dr-salma-noor",
      registrationNumber: "DEMO-9002",
    });
    expect((await call("delete", `/slots/${first!.id}`, cookies.salma)).status).toBe(404);
    expect((await call("patch", `/slots/${first!.id}`, cookies.salma).send(slot({ date: day(5) }))).status).toBe(404);

    await SlotModel.updateOne({ _id: first!.id }, { status: "booked" });
    expect((await call("delete", `/slots/${first!.id}`, cookies.karim)).status).toBe(409);
    expect((await call("patch", `/slots/${first!.id}`, cookies.karim).send(slot({ date: day(5) }))).status).toBe(409);
    expect((await call("delete", "/slots/not-an-id", cookies.karim)).status).toBe(404);
  });

  it("removes an open slot", async () => {
    const before = await mySlots();
    expect((await call("delete", `/slots/${before[1]!.id}`, cookies.karim)).status).toBe(200);
    expect(await mySlots()).toHaveLength(before.length - 1);
  });

  it("keeps the visit types in step with the slots", async () => {
    const modes = async () => (await request(app).get("/api/doctors/dr-karim-ali")).body.data.doctor.modes.sort();
    expect(await modes()).toEqual(["online"]);
    const visit = slot({ date: day(6), mode: "in-person" });
    expect((await call("post", "/slots", cookies.karim).send(visit)).status).toBe(201);
    expect(await modes()).toEqual(["in-person", "online"]);
    expect((await call("delete", `/slots/${(await mySlots()).at(-1)!.id}`, cookies.karim)).status).toBe(200);
    expect(await modes()).toEqual(["online"]);
  });
});
