import mongoose from "mongoose";
import request from "supertest";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { type Appointment, AppointmentModel } from "../src/modules/appointments/appointment.model.js";
import { ClinicModel } from "../src/modules/clinics/clinic.model.js";
import { DepartmentModel } from "../src/modules/departments/department.model.js";
import { DoctorModel } from "../src/modules/doctors/doctor.model.js";
import { PaymentModel } from "../src/modules/payments/payment.model.js";
import { ReviewModel } from "../src/modules/reviews/review.model.js";
import { listTicks, SlotModel } from "../src/modules/slots/slot.model.js";
import { UserModel } from "../src/modules/users/user.model.js";
import { dhakaDate } from "../src/utils/dhaka-time.js";
import { describeWithDatabase, loginAs } from "./helpers.js";

const HOUR = 3_600_000;
type Id = mongoose.Types.ObjectId;

describeWithDatabase("visits", () => {
  const cookies = {} as Record<"amina" | "bashir" | "karim" | "nadia" | "newDoctor", string>;
  const ids = {} as Record<"amina" | "bashir" | "karim" | "nadia" | "clinic", Id>;
  let offset = 0;

  const call = (method: "get" | "post" | "patch" | "put", path: string, cookie: string, body?: object) =>
    request(app)[method](`/api${path}`).set("Cookie", cookie).send(body);
  const move = (id: string, action: string, cookie = cookies.karim) => call("patch", `/operator/queue/${id}`, cookie, { action });
  const record = { diagnosis: "Tension headache", medicines: [{ name: "Paracetamol 500 mg", dose: "1+0+1", duration: "5 days", instruction: "" }], notes: "Sleep well." };
  const saveRecord = (id: string, cookie = cookies.karim, body: object = record) => call("put", `/operator/queue/${id}/record`, cookie, body);

  /** Makes a visit at its own time, with its slot. */
  async function visit(startsIn: number, changes: Partial<Appointment> = {}, doctor = ids.karim) {
    const startsAt = new Date(Date.now() + startsIn + ++offset * 60_000);
    const endsAt = new Date(startsAt.getTime() + 1000);
    const _id = new mongoose.Types.ObjectId();
    const paid = changes.paymentStatus !== "unpaid";
    const slot = await SlotModel.create({
      doctor, clinic: ids.clinic, doctorName: "Dr. Karim", startsAt, endsAt, ticks: [...listTicks(startsAt, endsAt)], mode: "online", fee: 900,
      status: paid ? "booked" : "held", heldUntil: paid ? undefined : new Date(Date.now() + HOUR), appointment: _id,
    });
    await AppointmentModel.create({
      _id, patient: ids.amina, doctor, clinic: ids.clinic, slot: slot._id, doctorName: "Dr. Karim", startsAt, endsAt,
      mode: "online", fee: 900, symptoms: "Headache since Sunday", phone: "01712345678", status: "confirmed", paymentStatus: "paid", ...changes,
    });
    return { id: String(_id), slot: slot._id };
  }
  const unpaid = { status: "pending", paymentStatus: "unpaid" } as const;

  beforeAll(async () => {
    cookies.amina = await loginAs("patient", "Amina Begum");
    cookies.bashir = await loginAs("patient", "Bashir Ahmed");
    cookies.karim = await loginAs("operator", "Karim");
    cookies.nadia = await loginAs("operator", "Nadia");
    cookies.newDoctor = await loginAs("operator", "New Doctor");
    const users = new Map((await UserModel.find().lean()).map((user) => [user.name, user._id]));
    ids.amina = users.get("Amina Begum")!;
    ids.bashir = users.get("Bashir Ahmed")!;
    const department = await DepartmentModel.create({ slug: "c", name: "C", specialist: "C", description: "C" });
    ids.clinic = (await ClinicModel.create({ slug: "t", name: "Test", city: "Dhaka", address: "Road 1", description: "A" }))._id;
    for (const [key, name] of [["karim", "Karim"], ["nadia", "Nadia"]] as const) {
      const doctor = await DoctorModel.create({
        user: users.get(name), slug: `dr-${key}`, name: `Dr. ${name}`, department: department._id, clinic: ids.clinic, city: "Dhaka",
        qualifications: "MBBS", registrationNumber: `T-${key}`, experienceYears: 5, bio: "A doctor", fee: 900, status: "approved",
      });
      ids[key] = doctor._id;
    }
  });
  beforeEach(() => mongoose.connection.collection("rate_limits").deleteMany({}).then(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  it("keeps each part for the right role", async () => {
    const { id } = await visit(-HOUR);
    for (const path of ["/appointments", "/payments", "/operator/queue"]) {
      expect((await request(app).get(`/api${path}`)).status).toBe(401);
    }
    expect((await call("get", "/appointments", cookies.karim)).status).toBe(403);
    expect((await call("get", "/payments", cookies.karim)).status).toBe(403);
    expect((await call("get", "/operator/queue", cookies.amina)).status).toBe(403);
    expect((await move(id, "arrived", cookies.amina)).status).toBe(403);
    expect((await call("get", "/operator/queue", cookies.newDoctor)).status).toBe(403);
  });

  it("hides one doctor's patients from another doctor", async () => {
    const { id } = await visit(-HOUR, { status: "in-progress" });
    expect((await call("get", `/operator/queue/${id}`, cookies.nadia)).status).toBe(404);
    expect((await move(id, "complete", cookies.nadia)).status).toBe(404);
    expect((await saveRecord(id, cookies.nadia)).status).toBe(404);
    expect((await AppointmentModel.findById(id).lean())?.record).toBeUndefined();
  });

  it("hides one patient's visits from another patient", async () => {
    const { id } = await visit(-HOUR, { status: "completed" });
    const list = (await call("get", "/appointments", cookies.bashir)).body.data.appointments;
    expect(list).toEqual([]);
    expect((await call("get", `/appointments/${id}`, cookies.bashir)).status).toBe(404);
    expect((await call("post", `/appointments/${id}/cancel`, cookies.bashir)).status).toBe(404);
    expect((await call("post", `/appointments/${id}/review`, cookies.bashir, { rating: 1, comment: "Not my visit at all" })).status).toBe(404);
  });

  it("moves a visit from arrival to completed, and the patient sees each step", async () => {
    const { id } = await visit(-HOUR);
    const seen = async () => {
      const { status, attendance } = (await call("get", `/appointments/${id}`, cookies.amina)).body.data.appointment;
      return [status, attendance];
    };
    expect((await move(id, "start")).status).toBe(409);
    expect((await saveRecord(id)).status).toBe(409);
    expect((await move(id, "arrived")).status).toBe(200);
    expect(await seen()).toEqual(["confirmed", "arrived"]);
    expect((await move(id, "complete")).status).toBe(409);
    expect((await move(id, "start")).status).toBe(200);
    expect((await move(id, "undo")).status).toBe(409);
    expect(await seen()).toEqual(["in-progress", "arrived"]);
    expect((await saveRecord(id)).status).toBe(200);
    expect((await move(id, "complete")).status).toBe(200);
    expect(await seen()).toEqual(["completed", "arrived"]);
    expect((await move(id, "start")).status).toBe(409);

    const { appointment } = (await call("get", `/appointments/${id}`, cookies.amina)).body.data;
    expect(appointment.record).toMatchObject({ diagnosis: "Tension headache", notes: "Sleep well." });
    expect(appointment.record.medicines).toEqual([{ name: "Paracetamol 500 mg", dose: "1+0+1", duration: "5 days" }]);
    expect(appointment.patient).toEqual({ name: "Amina Begum", phone: "01712345678" });
  });

  it("does not check anybody in before the day, or call a future visit missed", async () => {
    const { id } = await visit(72 * HOUR);
    expect((await move(id, "arrived")).body.message).toMatch(/day of the visit/);
    expect((await move(id, "missed")).body.message).toMatch(/not begun/);
    const past = await visit(-HOUR);
    expect((await move(past.id, "missed")).status).toBe(200);
    expect((await move(past.id, "start")).status).toBe(409);
    expect((await move(past.id, "undo")).status).toBe(200);
  });

  it("lists only paid visits of the chosen day", async () => {
    const later = await visit(120 * HOUR);
    const hidden = await visit(120 * HOUR, unpaid);
    const day = dhakaDate((await AppointmentModel.findById(later.id).lean())!.startsAt);
    const { visits, days } = (await call("get", `/operator/queue?date=${day}`, cookies.karim)).body.data;
    const shown = visits.map((item: { id: string }) => item.id);
    expect(shown).toContain(later.id);
    expect(shown).not.toContain(hidden.id);
    expect(days.find((item: { date: string }) => item.date === day).count).toBe(shown.length);
    expect((await call("get", `/operator/queue/${hidden.id}`, cookies.karim)).status).toBe(404);
    expect((await call("get", "/operator/queue?date=soon", cookies.karim)).status).toBe(400);
  });

  it("shows a doctor the history of their own visits only", async () => {
    const own = await visit(-48 * HOUR, { status: "completed", symptoms: "Older headache" });
    const other = await visit(-49 * HOUR, { status: "completed", symptoms: "Private matter" }, ids.nadia);
    const { id } = await visit(-HOUR);
    const { visit: detail } = (await call("get", `/operator/queue/${id}`, cookies.karim)).body.data;
    const history = detail.history.map((item: { id: string }) => item.id);
    expect(history).toContain(own.id);
    expect(history).not.toContain(other.id);
    expect(JSON.stringify(detail)).not.toMatch(/Private matter|example\.com/);
  });

  it("checks a prescription and keeps nothing extra from the form", async () => {
    const { id } = await visit(-HOUR, { status: "in-progress" });
    const bad = await saveRecord(id, cookies.karim, { diagnosis: "", medicines: [{ name: "Napa", dose: "", duration: "3 days" }] });
    expect(bad.status).toBe(400);
    expect(bad.body.errors.map((item: { field: string }) => item.field)).toEqual(["diagnosis", "medicines.0.dose"]);
    expect((await saveRecord(id, cookies.karim, { ...record, medicines: [], status: "completed", fee: 1 })).status).toBe(200);
    expect(await AppointmentModel.findById(id).lean()).toMatchObject({ status: "in-progress", fee: 900 });
  });

  it("cancels an unpaid booking and opens its slot at once", async () => {
    const { id, slot } = await visit(200 * HOUR, unpaid);
    const before = (await call("get", `/appointments/${id}`, cookies.amina)).body.data.appointment;
    expect(before).toMatchObject({ status: "pending", canPay: true });
    expect((await call("post", `/appointments/${id}/cancel`, cookies.amina)).status).toBe(200);
    expect(await SlotModel.findById(slot).lean()).toMatchObject({ status: "open" });
    expect((await call("post", `/appointments/${id}/cancel`, cookies.amina)).status).toBe(409);
  });

  it("does not cancel a paid visit, even one that was paid a moment ago", async () => {
    const paid = await visit(210 * HOUR);
    expect((await call("post", `/appointments/${paid.id}/cancel`, cookies.amina)).status).toBe(409);

    const { id, slot } = await visit(211 * HOUR, unpaid);
    const transactionId = "CS0123456789ABCDEF01234567";
    await PaymentModel.create({ transactionId, appointment: id, patient: ids.amina, doctor: ids.karim, amount: 900 });
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(Response.json({ element: [{ status: "VALID", tran_id: transactionId, amount: "900.00", currency: "BDT" }] })),
    );
    expect((await call("post", `/appointments/${id}/cancel`, cookies.amina)).status).toBe(409);
    expect(await AppointmentModel.findById(id).lean()).toMatchObject({ status: "confirmed", paymentStatus: "paid" });
    expect(await SlotModel.findById(slot).lean()).toMatchObject({ status: "booked" });
    const { payments } = (await call("get", "/payments", cookies.amina)).body.data;
    expect(payments).toMatchObject([{ transactionId, doctor: "Dr. Karim", amount: 900, status: "paid" }]);
    expect((await call("get", "/payments", cookies.bashir)).body.data.payments).toEqual([]);
  });

  it("says when an unpaid booking has lost its slot", async () => {
    const { id, slot } = await visit(220 * HOUR, unpaid);
    await SlotModel.updateOne({ _id: slot }, { heldUntil: new Date(0) });
    expect((await call("get", `/appointments/${id}`, cookies.amina)).body.data.appointment.canPay).toBe(false);
    await SlotModel.deleteOne({ _id: slot });
    expect((await call("get", "/appointments", cookies.amina)).status).toBe(200);
  });

  it("takes one review for each completed visit and updates the doctor's score", async () => {
    await ReviewModel.create({ doctor: ids.karim, patientName: "Old Patient", rating: 5, comment: "Very kind and careful" });
    const review = (id: string, rating: unknown = 2) =>
      call("post", `/appointments/${id}/review`, cookies.amina, { rating, comment: "The wait was rather long" });
    const open = await visit(-HOUR);
    expect((await review(open.id)).status).toBe(409);

    const { id } = await visit(-HOUR, { status: "completed" });
    expect((await review(id, 6)).status).toBe(400);
    expect((await review(id, 0)).status).toBe(400);
    const results = await Promise.all([review(id), review(id), review(id)]);
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409, 409]);
    expect(await DoctorModel.findById(ids.karim).lean()).toMatchObject({ rating: 3.5, reviewCount: 2 });
    const list = (await call("get", "/appointments", cookies.amina)).body.data.appointments;
    expect(list.find((item: { id: string }) => item.id === id).reviewed).toBe(true);
    // The public page shows a short name only.
    const page = JSON.stringify((await request(app).get("/api/doctors/dr-karim")).body);
    expect(page).toContain("Amina B.");
    expect(page).not.toContain("Amina Begum");
  });
});
