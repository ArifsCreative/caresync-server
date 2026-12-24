import mongoose from "mongoose";
import request from "supertest";
import { beforeAll, beforeEach, expect, it } from "vitest";
import app from "../src/app.js";
import { type Appointment, AppointmentModel } from "../src/modules/appointments/appointment.model.js";
import { ClinicModel } from "../src/modules/clinics/clinic.model.js";
import { DepartmentModel } from "../src/modules/departments/department.model.js";
import { DoctorModel } from "../src/modules/doctors/doctor.model.js";
import { type Payment, PaymentModel } from "../src/modules/payments/payment.model.js";
import { ReviewModel } from "../src/modules/reviews/review.model.js";
import { listTicks, SlotModel } from "../src/modules/slots/slot.model.js";
import { UserModel } from "../src/modules/users/user.model.js";
import { dhakaDate } from "../src/utils/dhaka-time.js";
import { describeWithDatabase, loginAs } from "./helpers.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
type Id = mongoose.Types.ObjectId;

describeWithDatabase("admin tools and analytics", () => {
  const cookies = {} as Record<"admin" | "second" | "amina" | "karim" | "nadia" | "newDoctor", string>;
  const ids = {} as Record<"admin" | "second" | "amina" | "karimUser" | "karim" | "nadia" | "clinic", Id>;
  let offset = 0;

  const call = (method: "get" | "post" | "patch" | "put" | "delete", path: string, cookie = cookies.admin, body?: object) =>
    request(app)[method](`/api${path}`).set("Cookie", cookie).send(body);

  /** Saves a visit, its slot and its payment, as a real booking would leave them. */
  async function visit(
    startsIn: number,
    { doctor = ids.karim, fee = 900, ...changes }: Partial<Appointment> = {},
    pay: Partial<Payment> = {},
  ) {
    const startsAt = new Date(Date.now() + startsIn + ++offset * 60_000);
    const endsAt = new Date(startsAt.getTime() + 1000);
    const [_id, payment] = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
    const paid = (changes.paymentStatus ?? "paid") === "paid";
    const slot = await SlotModel.create({
      doctor, clinic: ids.clinic, doctorName: "Dr. Karim", startsAt, endsAt, ticks: listTicks(startsAt, endsAt), mode: "online", fee,
      status: paid ? "booked" : "held", heldUntil: paid ? undefined : new Date(Date.now() + HOUR), appointment: _id,
    });
    await AppointmentModel.create({
      _id, patient: ids.amina, doctor, clinic: ids.clinic, slot: slot._id, doctorName: "Dr. Karim", startsAt, endsAt, mode: "online", fee,
      symptoms: "A private symptom", phone: "01712345678", status: "confirmed", paymentStatus: "paid", ...(paid && { payment }), ...changes,
    });
    await PaymentModel.create({
      _id: payment, transactionId: `CS${String(payment)}`, appointment: _id, patient: ids.amina, doctor, amount: fee,
      status: "paid", paidAt: new Date(), ...pay,
    });
    return { id: String(_id), slot: slot._id, payment: String(payment) };
  }
  const risky = () => visit(DAY, { status: "pending", paymentStatus: "unpaid" }, { status: "review", reviewReason: "risky" });
  const statusOf = async (id: string) => {
    const saved = await AppointmentModel.findById(id).lean();
    return `${saved?.status} ${saved?.paymentStatus}`;
  };

  beforeAll(async () => {
    cookies.admin = await loginAs("admin", "Main Admin");
    cookies.second = await loginAs("admin", "Second Admin");
    cookies.amina = await loginAs("patient", "Amina Begum");
    cookies.karim = await loginAs("operator", "Karim");
    cookies.nadia = await loginAs("operator", "Nadia");
    cookies.newDoctor = await loginAs("operator", "New Doctor");
    const users = new Map((await UserModel.find().lean()).map((user) => [user.name, user._id]));
    ids.admin = users.get("Main Admin")!;
    ids.second = users.get("Second Admin")!;
    ids.amina = users.get("Amina Begum")!;
    ids.karimUser = users.get("Karim")!;
    await UserModel.updateOne({ _id: ids.admin }, { owner: true });
    ids.clinic = (await ClinicModel.create({ slug: "t", name: "Test", city: "Dhaka", address: "Road 1", description: "A" }))._id;
    for (const [key, name, department] of [["karim", "Karim", "Cardiology"], ["nadia", "Nadia", "Neurology"]] as const) {
      const { _id } = await DepartmentModel.create({ slug: department.toLowerCase(), name: department, specialist: department, description: "D" });
      const doctor = await DoctorModel.create({
        user: users.get(name), slug: `dr-${key}`, name: `Dr. ${name}`, department: _id, clinic: ids.clinic, city: "Dhaka",
        qualifications: "MBBS", registrationNumber: `T-${key}`, experienceYears: 5, bio: "A doctor", fee: 900, status: "approved",
      });
      ids[key] = doctor._id;
    }
  });
  beforeEach(async () => {
    await Promise.all(["appointments", "slots", "payments", "reviews"].map((name) => mongoose.connection.collection(name).deleteMany({})));
  });

  it.each([
    ["get", "/admin/users"], ["patch", "/admin/users/6b2bbdc47c441986451ac627/role"], ["patch", "/admin/users/6b2bbdc47c441986451ac627/status"],
    ["get", "/admin/bookings"], ["post", "/admin/bookings/6b2bbdc47c441986451ac627/cancel"], ["get", "/admin/payments"],
    ["patch", "/admin/payments/6b2bbdc47c441986451ac627"], ["post", "/admin/departments"], ["put", "/admin/departments/cardiology"],
    ["delete", "/admin/departments/cardiology"],
  ] as const)("keeps %s %s for admins", async (method, path) => {
    expect((await call(method, path, "")).status).toBe(401);
    expect((await call(method, path, cookies.amina)).status).toBe(403);
    expect((await call(method, path, cookies.karim)).status).toBe(403);
  });

  it("adds up one doctor's visits, months, revenue and ratings", async () => {
    await visit(DAY);
    await visit(-DAY, { status: "completed", fee: 1500, mode: "in-person" });
    await visit(-DAY, { attendance: "missed" });
    await visit(DAY, { status: "pending", paymentStatus: "unpaid" }, { status: "unpaid" });
    await visit(-400 * DAY, { status: "completed", fee: 100 });
    await visit(DAY, { doctor: ids.nadia, fee: 5000 });
    await ReviewModel.create([5, 4, 4].map((rating) => ({ doctor: ids.karim, patientName: "Amina Begum", rating, comment: "Good" })));
    await ReviewModel.create({ doctor: ids.nadia, patientName: "Amina Begum", rating: 1, comment: "Late" });

    const { data } = (await call("get", "/analytics/operator", cookies.karim)).body;
    expect(data.totals).toEqual({ appointments: 4, revenue: 3400, completed: 2, upcoming: 1, missed: 1, online: 3 });
    expect(data.feedback).toEqual({ average: 4.3, count: 3, stars: [0, 0, 0, 2, 1] });
    expect(data.months.length).toBeGreaterThanOrEqual(6);
    const sum = data.months.reduce((total: number, month: { revenue: number }) => total + month.revenue, 0);
    expect(sum).toBe(3300);
    expect(data.months.at(-1).month >= dhakaDate(new Date()).slice(0, 7)).toBe(true);
    expect(JSON.stringify(data)).not.toMatch(/Begum|private symptom/);
  });

  it("keeps the figures for the doctor who owns them", async () => {
    expect((await request(app).get("/api/analytics/operator")).status).toBe(401);
    expect((await call("get", "/analytics/operator", cookies.amina)).status).toBe(403);
    expect((await call("get", "/analytics/operator")).status).toBe(403);
    expect((await call("get", "/analytics/operator", cookies.newDoctor)).status).toBe(403);
    const { data } = (await call("get", `/analytics/operator?doctor=${ids.karim}`, cookies.nadia)).body;
    expect(data.totals).toMatchObject({ appointments: 0, revenue: 0 });
  });

  it("sums up the whole site", async () => {
    await visit(DAY);
    await visit(DAY, { status: "in-progress" });
    await visit(-DAY, { status: "completed" });
    await visit(-DAY); // never marked, so it is over and not active
    await visit(DAY, { doctor: ids.nadia, fee: 2000 });
    await risky();
    const { data } = (await call("get", "/admin/overview")).body;
    expect(data).toMatchObject({ revenue: 5600, activeAppointments: 3, toReview: { count: 1, amount: 900 } });
    expect(data.users).toEqual({ patient: 1, operator: 3, admin: 2 });
    expect(data.topSpecialties).toEqual([
      { name: "Cardiology", appointments: 4, revenue: 3600 },
      { name: "Neurology", appointments: 1, revenue: 2000 },
    ]);
    expect(data.months).toHaveLength(6);
    expect(data.months.at(-1)).toMatchObject({ revenue: 5600, payments: 5 });
  });

  it("finds users and never shows a password hash", async () => {
    await UserModel.updateOne({ _id: ids.amina }, { passwordHash: "secret-hash" });
    const res = await call("get", "/admin/users?q=AMINA&role=patient");
    expect(res.body.data.users).toHaveLength(1);
    expect(JSON.stringify(res.body)).not.toMatch(/hash/i);
    expect((await call("get", "/admin/users?q=.*")).body.data.total).toBe(0);
    expect((await call("get", "/admin/users?q=a&q=b")).status).toBe(400);
    expect((await call("get", "/admin/users?role=king")).status).toBe(400);
  });

  it("protects the owner and the admin's own account", async () => {
    const change = (id: Id, cookie: string) =>
      Promise.all([
        call("patch", `/admin/users/${id}/role`, cookie, { role: "patient" }),
        call("patch", `/admin/users/${id}/status`, cookie, { status: "suspended" }),
      ]).then((all) => all.map(({ status }) => status));
    expect(await change(ids.admin, cookies.second)).toEqual([403, 403]);
    expect(await change(ids.admin, cookies.admin)).toEqual([409, 409]);
    expect(await UserModel.findById(ids.admin).lean()).toMatchObject({ role: "admin", status: "active" });
    expect((await call("patch", `/admin/users/${ids.second}/role`, cookies.admin, { role: "patient", owner: true })).status).toBe(200);
    expect((await call("get", "/admin/overview", cookies.second)).status).toBe(403);
    expect((await UserModel.findById(ids.second).lean())?.owner).toBeUndefined();
    await UserModel.updateOne({ _id: ids.second }, { role: "admin" });
  });

  it("hides a suspended doctor everywhere and brings them back", async () => {
    await visit(DAY);
    const setStatus = (status: string) => call("patch", `/admin/users/${ids.karimUser}/status`, cookies.admin, { status });
    const held = await visit(2 * DAY, { status: "pending", paymentStatus: "unpaid" }, { status: "unpaid" });

    expect((await setStatus("suspended")).body.message).toMatch(/still ahead: 1/);
    expect((await call("get", "/operator/queue", cookies.karim)).status).toBe(403);
    expect((await request(app).get("/api/doctors/dr-karim")).status).toBe(404);
    expect((await request(app).get("/api/doctors")).body.data.doctors.map((d: { slug: string }) => d.slug)).toEqual(["dr-nadia"]);
    expect((await call("post", "/payments/start", cookies.amina, { appointmentId: held.id })).status).toBe(409);
    const detail = (await call("get", `/admin/doctors/${ids.karim}`)).body.data.doctor;
    expect(detail.status).toBe("suspended");
    const approve = { decision: "approve", submittedAt: detail.submittedAt };
    expect((await call("patch", `/admin/doctors/${ids.karim}/decision`, cookies.admin, approve)).status).toBe(409);

    expect((await setStatus("active")).status).toBe(200);
    expect((await request(app).get("/api/doctors/dr-karim")).status).toBe(200);
  });

  it("does not list a rejected doctor just because the account is reactivated", async () => {
    await DoctorModel.updateOne({ _id: ids.nadia }, { status: "rejected" });
    const { user } = (await DoctorModel.findById(ids.nadia).lean())!;
    await call("patch", `/admin/users/${user}/status`, cookies.admin, { status: "suspended" });
    await call("patch", `/admin/users/${user}/status`, cookies.admin, { status: "active" });
    expect((await DoctorModel.findById(ids.nadia).lean())?.status).toBe("rejected");
    await DoctorModel.updateOne({ _id: ids.nadia }, { status: "approved" });
  });

  it("changes a role only when no paid visit is ahead, and hides the profile of a former doctor", async () => {
    const { id } = await visit(DAY);
    const setRole = (role: string) => call("patch", `/admin/users/${ids.karimUser}/role`, cookies.admin, { role });
    expect((await setRole("patient")).status).toBe(409);
    await AppointmentModel.deleteOne({ _id: id });
    expect((await setRole("patient")).status).toBe(200);
    expect((await request(app).get("/api/doctors/dr-karim")).status).toBe(404);
    expect((await call("get", "/operator/queue", cookies.karim)).status).toBe(403);
    expect((await setRole("operator")).status).toBe(200);
    expect((await request(app).get("/api/doctors/dr-karim")).status).toBe(200);
  });

  it("lists every booking without medical details", async () => {
    await visit(DAY);
    await visit(-DAY, { status: "completed", record: { diagnosis: "A private diagnosis", medicines: [], issuedAt: new Date() } });
    const res = await call("get", "/admin/bookings");
    expect(res.body.data.total).toBe(2);
    expect(JSON.stringify(res.body)).not.toMatch(/private|01712345678/);
    expect((await call("get", "/admin/bookings?status=completed")).body.data.total).toBe(1);
    expect((await call("get", "/admin/bookings?q=amina")).body.data.total).toBe(2);
    expect((await call("get", "/admin/bookings?q=nobody")).body.data.total).toBe(0);
  });

  it("cancels a paid visit, frees the slot and records its refund", async () => {
    const { id, slot, payment } = await visit(DAY);
    const cancel = () => call("post", `/admin/bookings/${id}/cancel`);
    expect((await cancel()).status).toBe(200);
    expect((await cancel()).status).toBe(200); // safe to press twice
    expect(await statusOf(id)).toBe("cancelled unpaid");
    expect((await SlotModel.findById(slot).lean())?.status).toBe("open");
    const mine = (await call("get", `/appointments/${id}`, cookies.amina)).body.data.appointment;
    expect(mine).toMatchObject({ cancelledBy: "admin", payment: { status: "review" } });
    expect((await call("get", "/admin/overview")).body.data).toMatchObject({ revenue: 0, toReview: { count: 1, amount: 900 } });
    expect((await call("get", "/analytics/operator", cookies.karim)).body.data.totals.revenue).toBe(0);

    const settle = (body: object) => call("patch", `/admin/payments/${payment}`, cookies.admin, body);
    expect((await settle({ action: "accept" })).status).toBe(409);
    expect((await settle({ action: "refunded", reference: "" })).status).toBe(400);
    expect((await settle({ action: "refunded", reference: "RF-12345" })).status).toBe(200);
    expect((await settle({ action: "refunded", reference: "RF-12345" })).status).toBe(409);
    expect(await PaymentModel.findById(payment).lean()).toMatchObject({ status: "refunded", refundReference: "RF-12345", settledBy: ids.admin });
    expect((await call("get", "/payments", cookies.amina)).body.data.payments[0].status).toBe("refunded");
  });

  it("does not cancel visits that are unpaid, started or finished", async () => {
    const started = await visit(DAY, { status: "in-progress" });
    const done = await visit(-DAY, { status: "completed" });
    const unpaid = await visit(DAY, { status: "pending", paymentStatus: "unpaid" }, { status: "unpaid" });
    for (const { id } of [started, done, unpaid]) expect((await call("post", `/admin/bookings/${id}/cancel`)).status).toBe(409);
    expect((await call("post", "/admin/bookings/6b2bbdc47c441986451ac627/cancel")).status).toBe(404);
    expect((await call("post", "/admin/bookings/zzz/cancel")).status).toBe(400);
  });

  it("accepts a risky payment and confirms the visit", async () => {
    const { id, slot, payment } = await risky();
    expect((await call("patch", `/admin/payments/${payment}`, cookies.admin, { action: "accept" })).status).toBe(200);
    expect(await statusOf(id)).toBe("confirmed paid");
    expect((await SlotModel.findById(slot).lean())?.status).toBe("booked");
    expect((await PaymentModel.findById(payment).lean())?.status).toBe("paid");
  });

  it("refunds a risky payment and frees the slot", async () => {
    const { id, slot, payment } = await risky();
    const res = await call("patch", `/admin/payments/${payment}`, cookies.admin, { action: "refunded", reference: "RF-777" });
    expect(res.status).toBe(200);
    expect(await statusOf(id)).toBe("cancelled unpaid");
    expect((await SlotModel.findById(slot).lean())?.status).toBe("open");
  });

  it("asks for a refund when a risky payment can no longer be used", async () => {
    const { slot, payment } = await risky();
    await SlotModel.updateOne({ _id: slot }, { status: "booked", appointment: new mongoose.Types.ObjectId() });
    expect((await call("patch", `/admin/payments/${payment}`, cookies.admin, { action: "accept" })).status).toBe(409);
    expect(await PaymentModel.findById(payment).lean()).toMatchObject({ status: "review", reviewReason: "slot-taken" });
  });

  it("lists transactions with totals and search", async () => {
    const { payment } = await visit(DAY);
    await visit(DAY, { status: "pending", paymentStatus: "unpaid" }, { status: "failed" });
    const { data } = (await call("get", "/admin/payments?status=paid")).body;
    expect(data.payments).toHaveLength(1);
    expect(data.totals).toMatchObject({ paid: { count: 1, amount: 900 }, failed: { count: 1 }, refunded: { count: 0, amount: 0 } });
    expect((await call("get", `/admin/payments?q=cs${payment}`)).body.data.total).toBe(1);
  });

  it("adds, edits and removes departments", async () => {
    const input = { name: "Eye Care", specialist: "Ophthalmologist", description: "Care for eyes and sight at every age.", conditions: ["Dry eyes", "dry eyes", "Cataract"] };
    expect((await call("post", "/admin/departments", cookies.admin, input)).status).toBe(201);
    expect((await call("post", "/admin/departments", cookies.admin, input)).status).toBe(409);
    expect((await call("post", "/admin/departments", cookies.admin, { ...input, name: "" })).status).toBe(400);
    expect((await call("put", "/admin/departments/eye-care", cookies.admin, { ...input, name: "Cardiology" })).status).toBe(409);
    expect((await call("put", "/admin/departments/eye-care", cookies.admin, { ...input, name: "Eye Clinic", slug: "hacked" })).status).toBe(200);
    const saved = (await request(app).get("/api/departments")).body.data.departments.at(-1);
    expect(saved).toMatchObject({ slug: "eye-care", name: "Eye Clinic" });
    expect(saved.conditions).toHaveLength(2);
    expect((await call("delete", "/admin/departments/cardiology")).status).toBe(409);
    expect((await call("delete", "/admin/departments/eye-care")).status).toBe(200);
    expect((await call("delete", "/admin/departments/eye-care")).status).toBe(404);
  });
});
