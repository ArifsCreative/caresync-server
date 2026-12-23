import mongoose from "mongoose";
import request from "supertest";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { AppointmentModel } from "../src/modules/appointments/appointment.model.js";
import { ClinicModel } from "../src/modules/clinics/clinic.model.js";
import { DepartmentModel } from "../src/modules/departments/department.model.js";
import { DoctorModel } from "../src/modules/doctors/doctor.model.js";
import { PaymentModel } from "../src/modules/payments/payment.model.js";
import { listTicks, SlotModel } from "../src/modules/slots/slot.model.js";
import { describeWithDatabase, loginAs } from "./helpers.js";

/** A stand-in for SSLCommerz. "paid" holds what it would say about each transaction. */
const paid = new Map<string, Record<string, unknown>>();
let sessions: URLSearchParams[] = [];
let gatewayPage = "https://sandbox.sslcommerz.com/EasyCheckOut/test";
let offline = false;

function fakeGateway(input: unknown, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  if (offline) return Promise.reject(new TypeError("fetch failed"));
  if (url.pathname === "/gwprocess/v4/api.php") {
    sessions.push(init?.body as URLSearchParams);
    return Promise.resolve(Response.json({ status: "SUCCESS", GatewayPageURL: gatewayPage }));
  }
  if (url.pathname.endsWith("validationserverAPI.php")) {
    const record = [...paid.values()].find((item) => item.val_id === url.searchParams.get("val_id"));
    return Promise.resolve(Response.json(record ?? { status: "INVALID_TRANSACTION" }));
  }
  const record = paid.get(url.searchParams.get("tran_id") ?? "");
  return Promise.resolve(Response.json({ APIConnect: "DONE", element: record ? [record] : [] }));
}

describeWithDatabase("booking and payment", () => {
  const cookies = {} as Record<"amina" | "bashir" | "doctor", string>;
  let doctor: mongoose.Types.ObjectId;
  let clinic: mongoose.Types.ObjectId;
  let hour = 0;

  const post = (path: string, cookie: string, body: object) => request(app).post(`/api${path}`).set("Cookie", cookie).send(body);
  const details = { symptoms: "Chest pain when I climb the stairs.", phone: "+880 1712-345678" };
  const book = (slotId: string, cookie = cookies.amina) => post("/appointments", cookie, { slotId, ...details });
  const start = (appointmentId: string, cookie = cookies.amina) => post("/payments/start", cookie, { appointmentId });
  const callback = (kind: string, body: object) =>
    request(app).post(`/api/payments/callback/${kind}`).set("Origin", "https://sandbox.sslcommerz.com").type("form").send(body);
  const tranId = () => sessions.at(-1)!.get("tran_id")!;
  const pay = (tran_id: string, extra = {}) => {
    const record = { status: "VALID", tran_id, val_id: `val${tran_id}`, amount: "900.00", currency_type: "BDT", risk_level: "0", card_type: "VISA-Test", ...extra };
    paid.set(tran_id, record);
    return { tran_id, val_id: record.val_id, status: "VALID" };
  };
  const statusOf = async (id: string) => {
    const saved = await AppointmentModel.findById(id).lean();
    return `${saved?.status} ${saved?.paymentStatus}`;
  };

  async function newSlot() {
    const startsAt = new Date(Date.now() + ++hour * 3_600_000);
    const endsAt = new Date(startsAt.getTime() + 1_800_000);
    const slot = await SlotModel.create({
      doctor, clinic, doctorName: "Dr. Karim", startsAt, endsAt, ticks: listTicks(startsAt, endsAt), mode: "online", fee: 900,
    });
    return slot.id as string;
  }
  async function newBooking(cookie = cookies.amina) {
    const slot = await newSlot();
    const id = (await book(slot, cookie)).body.data.id as string;
    await start(id, cookie);
    return { slot, id, tran: tranId() };
  }

  beforeAll(async () => {
    cookies.amina = await loginAs("patient", "Amina Begum");
    cookies.bashir = await loginAs("patient", "Bashir Ahmed");
    cookies.doctor = await loginAs("operator");
    const department = await DepartmentModel.create({ slug: "c", name: "C", specialist: "C", description: "C" });
    const place = await ClinicModel.create({ slug: "t", name: "Test", city: "Dhaka", address: "Road 1", description: "A" });
    clinic = place._id;
    const saved = await DoctorModel.create({
      user: new mongoose.Types.ObjectId(), slug: "dr-karim", name: "Dr. Karim", department: department._id, clinic, city: "Dhaka",
      qualifications: "MBBS", registrationNumber: "T-1", experienceYears: 5, bio: "A doctor", fee: 900, status: "approved",
    });
    doctor = saved._id;
  });
  beforeEach(async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(fakeGateway);
    vi.spyOn(console, "error").mockImplementation(() => {});
    sessions = [];
    offline = false;
    gatewayPage = "https://sandbox.sslcommerz.com/EasyCheckOut/test";
    await mongoose.connection.collection("rate_limits").deleteMany({});
    await SlotModel.updateMany({ status: "held" }, { heldUntil: new Date(0) }); // earlier tests must not use up the limit
  });
  afterEach(() => vi.restoreAllMocks());

  it("lets only logged-in patients book", async () => {
    const slotId = await newSlot();
    expect((await request(app).post("/api/appointments").send({ slotId, ...details })).status).toBe(401);
    expect((await book(slotId, cookies.doctor)).status).toBe(403);
    expect((await post("/appointments", cookies.amina, { slotId, symptoms: "x", phone: "12" })).body.errors).toHaveLength(2);
  });

  it("holds the slot and ignores a fee sent by the browser", async () => {
    const slotId = await newSlot();
    const res = await post("/appointments", cookies.amina, { slotId, ...details, fee: 10, status: "confirmed" });
    expect(res.status).toBe(201);
    const saved = await AppointmentModel.findById(res.body.data.id).lean();
    expect(saved).toMatchObject({ fee: 900, status: "pending", paymentStatus: "unpaid", phone: "01712345678" });
    const { week } = (await request(app).get("/api/doctors/dr-karim")).body.data.doctor;
    expect(week.flatMap((d: { slots: object[] }) => d.slots).find((s: { id: string }) => s.id === slotId).open).toBe(false);
    // Pressing the button twice continues the same booking.
    expect((await book(slotId)).body.data.id).toBe(res.body.data.id);
    expect((await book(slotId, cookies.bashir)).status).toBe(409);
  });

  it("gives the slot to exactly one of many patients who ask at once", async () => {
    const slotId = await newSlot();
    const people = await Promise.all(["a", "b", "c", "d", "e", "f"].map((x) => loginAs("patient", `Racer ${x}`)));
    const results = await Promise.all(people.map((cookie) => book(slotId, cookie)));
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    expect(await AppointmentModel.countDocuments({ slot: slotId })).toBe(1);
  });

  it("stops one patient from holding many slots", async () => {
    for (let i = 0; i < 3; i++) expect((await book(await newSlot(), cookies.bashir)).status).toBe(201);
    expect((await book(await newSlot(), cookies.bashir)).status).toBe(409);
  });

  it("sends SSLCommerz the stored fee and nothing medical", async () => {
    const { tran } = await newBooking();
    const sent = Object.fromEntries(sessions[0]!);
    expect(sent).toMatchObject({ total_amount: "900.00", currency: "BDT", tran_id: tran });
    expect(tran.length).toBeLessThanOrEqual(30);
    expect(sent.success_url).toBe("http://localhost:3000/api/payments/callback/success");
    expect(JSON.stringify(sent)).not.toMatch(/chest|karim/i);
  });

  it("refuses to pay for somebody else's booking, or to read it", async () => {
    const { id } = await newBooking();
    expect((await start(id, cookies.bashir)).status).toBe(404);
    expect((await request(app).get(`/api/appointments/${id}`).set("Cookie", cookies.bashir)).status).toBe(404);
  });

  it("never sends the patient to an address outside SSLCommerz", async () => {
    gatewayPage = "https://sslcommerz.com.evil.example/pay";
    const id = (await book(await newSlot())).body.data.id;
    expect((await start(id)).status).toBe(502);
  });

  it("confirms a verified payment and redirects to the result page", async () => {
    const { id, slot, tran } = await newBooking();
    const res = await callback("success", pay(tran));
    expect(res.status).toBe(303);
    expect(res.headers.location).toBe(`http://localhost:3000/payment/success?booking=${id}`);
    expect(await statusOf(id)).toBe("confirmed paid");
    expect((await SlotModel.findById(slot).lean())?.status).toBe("booked");
    expect(await PaymentModel.findOne({ transactionId: tran }).lean()).toMatchObject({ status: "paid", method: "VISA-Test" });
    expect((await start(id)).status).toBe(409);
  });

  it.each([
    ["a transaction SSLCommerz does not know", null],
    ["a smaller amount", { amount: "10.00" }],
    ["another currency", { currency_type: "USD" }],
    ["a failed status", { status: "FAILED" }],
    ["another person's transaction", { tran_id: "CS000000000000000000000000" }],
  ])("does not believe a success message with %s", async (_name, extra) => {
    const { id, tran } = await newBooking();
    if (extra) pay(tran, extra);
    const res = await callback("success", { tran_id: tran, val_id: `val${tran}`, status: "VALID", amount: "900.00" });
    expect(res.status).toBe(303);
    expect(await statusOf(id)).toBe("pending unpaid");
  });

  it("gives the same result however many times the message arrives", async () => {
    const { id, tran } = await newBooking();
    const message = pay(tran);
    await Promise.all([callback("success", message), callback("ipn", message), callback("ipn", message)]);
    await callback("ipn", message);
    expect(await statusOf(id)).toBe("confirmed paid");
    expect(await PaymentModel.find({ appointment: id }).lean()).toMatchObject([{ status: "paid" }]);
  });

  it("keeps the slot after a failure, so the patient can try again", async () => {
    const { id, tran } = await newBooking();
    expect((await callback("fail", { tran_id: tran })).headers.location).toContain("/payment/fail?booking=");
    expect(await statusOf(id)).toBe("pending unpaid");
    expect((await start(id)).status).toBe(201);
    await callback("success", pay(tranId()));
    expect(await statusOf(id)).toBe("confirmed paid");
  });

  it("cannot undo a paid booking with a forged failure", async () => {
    const { id, tran } = await newBooking();
    await callback("success", pay(tran));
    await callback("cancel", { tran_id: tran });
    await callback("fail", { tran_id: tran });
    expect(await statusOf(id)).toBe("confirmed paid");
    expect((await PaymentModel.findOne({ transactionId: tran }).lean())?.status).toBe("paid");
  });

  it("finds a payment when the patient never came back", async () => {
    const { id, tran } = await newBooking();
    pay(tran);
    const res = await post("/payments/check", cookies.amina, { appointmentId: id });
    expect(res.body.data.appointment).toMatchObject({ status: "confirmed", payment: { status: "paid" } });
  });

  it("finishes later when SSLCommerz is offline at first", async () => {
    const { id, tran } = await newBooking();
    const message = pay(tran);
    offline = true;
    expect((await callback("success", message)).status).toBe(303);
    expect((await callback("ipn", message)).status).toBe(503);
    expect(await statusOf(id)).toBe("pending unpaid");
    offline = false;
    await callback("ipn", message);
    expect(await statusOf(id)).toBe("confirmed paid");
  });

  it("passes the slot on when a hold runs out, and flags a late payment for a refund", async () => {
    const { id, slot, tran } = await newBooking();
    await SlotModel.updateOne({ _id: slot }, { heldUntil: new Date(Date.now() - 1000) });
    const second = await book(slot, cookies.bashir);
    expect(second.status).toBe(201);
    expect(await statusOf(id)).toBe("cancelled unpaid");

    await callback("ipn", pay(tran));
    expect(await statusOf(id)).toBe("cancelled unpaid");
    expect(await PaymentModel.findOne({ transactionId: tran }).lean()).toMatchObject({ status: "review", reviewReason: "slot-taken" });
    await start(second.body.data.id, cookies.bashir);
    await callback("success", pay(tranId()));
    expect(await statusOf(second.body.data.id)).toBe("confirmed paid");
  });

  it("still accepts a late payment while nobody else has the slot", async () => {
    const { id, slot, tran } = await newBooking();
    await SlotModel.updateOne({ _id: slot }, { heldUntil: new Date(Date.now() - 1000) });
    await callback("ipn", pay(tran));
    expect(await statusOf(id)).toBe("confirmed paid");
  });

  it("flags a second payment and a risky payment", async () => {
    const first = await newBooking();
    await start(first.id);
    const secondTran = tranId();
    await callback("success", pay(first.tran));
    await callback("success", pay(secondTran));
    expect((await PaymentModel.findOne({ transactionId: secondTran }).lean())?.reviewReason).toBe("paid-twice");

    const risky = await newBooking();
    await callback("success", pay(risky.tran, { risk_level: "1" }));
    expect(await statusOf(risky.id)).toBe("pending unpaid");
    expect((await PaymentModel.findOne({ transactionId: risky.tran }).lean())?.reviewReason).toBe("risky");
  });

  it("does not renew a hold for ever, or after the doctor changed the slot", async () => {
    const old = await newBooking();
    await AppointmentModel.collection.updateOne(
      { _id: new mongoose.Types.ObjectId(old.id) },
      { $set: { createdAt: new Date(Date.now() - 61 * 60_000) } },
    );
    expect((await start(old.id)).status).toBe(409);
    const changed = await newBooking();
    await SlotModel.updateOne({ _id: changed.slot }, { fee: 5000 });
    expect((await start(changed.id)).status).toBe(409);
  });

  it("answers strange callbacks calmly", async () => {
    expect((await callback("success", {})).headers.location).toBe("http://localhost:3000/payment/success");
    expect((await callback("success", { "tran_id[$ne]": "x" })).status).toBe(303);
    expect((await request(app).get("/api/payments/callback/cancel?tran_id=nope")).status).toBe(303);
    expect((await callback("ipn", { tran_id: "x" })).status).toBe(200);
  });

  it("still refuses other websites everywhere else", async () => {
    const res = await request(app).post("/api/payments/start").set("Cookie", cookies.amina).set("Origin", "https://sandbox.sslcommerz.com").send({});
    expect(res.status).toBe(403);
  });
});
