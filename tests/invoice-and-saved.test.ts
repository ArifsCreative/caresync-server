import mongoose from "mongoose";
import request from "supertest";
import { beforeAll, expect, it } from "vitest";
import app from "../src/app.js";
import { AppointmentModel } from "../src/modules/appointments/appointment.model.js";
import { ClinicModel } from "../src/modules/clinics/clinic.model.js";
import { DepartmentModel } from "../src/modules/departments/department.model.js";
import { DoctorModel, type DoctorStatus } from "../src/modules/doctors/doctor.model.js";
import { PaymentModel } from "../src/modules/payments/payment.model.js";
import { MAX_SAVED } from "../src/modules/saved/saved.service.js";
import { UserModel } from "../src/modules/users/user.model.js";
import { fromDhaka } from "../src/utils/dhaka-time.js";
import { describeWithDatabase, loginAs } from "./helpers.js";

type Id = mongoose.Types.ObjectId;

describeWithDatabase("invoices and saved doctors", () => {
  const cookies = {} as Record<"amina" | "bashir" | "doctor" | "admin", string>;
  let department: Id;
  let clinic: Id;

  const call = (method: "get" | "put" | "delete", path: string, cookie = cookies.amina) =>
    request(app)[method](`/api${path}`).set("Cookie", cookie);

  const addDoctor = (slug: string, status: DoctorStatus = "approved") =>
    DoctorModel.create({
      user: new mongoose.Types.ObjectId(), slug, name: `Dr. ${slug}`, department, clinic, city: "Dhaka", qualifications: "MBBS (DMC), FCPS",
      registrationNumber: `BMDC-${slug}`, experienceYears: 5, bio: "A doctor", fee: 1200, status,
    });

  async function addVisit(doctorName = "Dr. Karim", patientName = "Amina Begum") {
    const [patient, doctor, _id] = [await UserModel.findOne({ name: patientName }), await DoctorModel.findOne({ slug: "karim" }), new mongoose.Types.ObjectId()];
    const pay = (suffix: string, paidAt: Date, status: "paid" | "review") =>
      PaymentModel.create({ transactionId: `CS-${String(_id)}-${suffix}`, appointment: _id, patient: patient!._id, doctor: doctor!._id, amount: 1200, status, paidAt, validationId: `val-${suffix}`, method: "VISA-Dutch Bangla" });
    const payment = await pay("one", new Date("2026-12-01T05:00:00Z"), "paid");
    await pay("two", new Date("2026-12-01T06:00:00Z"), "review");
    await AppointmentModel.create({
      _id, patient: patient!._id, doctor: doctor!._id, clinic, slot: new mongoose.Types.ObjectId(), doctorName, startsAt: fromDhaka("2026-12-20", "17:30"),
      endsAt: fromDhaka("2026-12-20", "18:00"), mode: "online", fee: 1200, symptoms: "A private headache", phone: "01712345678", status: "confirmed",
      paymentStatus: "paid", payment: payment._id,
    });
    return String(_id);
  }

  const getPdf = async (id: string, cookie = cookies.amina) => {
    const response = await call("get", `/appointments/${id}/invoice`, cookie).buffer().parse((res, done) => {
      const parts: Buffer[] = [];
      res.on("data", (part: Buffer) => parts.push(part));
      res.on("end", () => done(null, Buffer.concat(parts)));
    });
    return { response, text: (response.body as Buffer).toString("latin1") };
  };

  beforeAll(async () => {
    cookies.amina = await loginAs("patient", "Amina Begum");
    cookies.bashir = await loginAs("patient", "Bashir Ahmed");
    cookies.doctor = await loginAs("operator");
    cookies.admin = await loginAs("admin");
    department = (await DepartmentModel.create({ slug: "c", name: "Cardiology", specialist: "Cardiologist", description: "C" }))._id;
    clinic = (await ClinicModel.create({ slug: "t", name: "Test Clinic", city: "Dhaka", address: "Road 1", description: "A" }))._id;
    await addDoctor("karim");
    await addDoctor("nadia");
    await addDoctor("hidden", "pending");
  });

  it("sends an invoice with everything about the paid visit", async () => {
    const id = await addVisit();
    const { response, text } = await getPdf(id);
    expect(response.status).toBe(200);
    expect(response.headers["content-type"]).toBe("application/pdf");
    expect(response.headers["content-disposition"]).toBe(`attachment; filename=caresync-invoice-CS-${id}-one.pdf`);
    expect(response.headers["cache-control"]).toBe("no-store");
    for (const part of ["Amina Begum", "Dr. Karim", "BMDC-karim", "Sunday", "20 December 2026", "5:30 pm to 6:00 pm", "Online visit", "Test Clinic", "BDT 1,200", "Payment confirmed", "confirmed by SSLCommerz", `CS-${id}-one`, "VISA-Dutch Bangla"]) {
      expect(text).toContain(part);
    }
    expect(text).toContain("MBBS \\(DMC\\), FCPS");
    // An invoice gets shared with offices, so nothing about health belongs in it.
    expect(text).not.toContain("headache");
  });

  it("shows the payment that confirmed the visit, not a second one", async () => {
    const id = await addVisit();
    const { appointment } = (await call("get", `/appointments/${id}`)).body.data;
    expect(appointment.payment.transactionId).toBe(`CS-${id}-one`);
  });

  it("still works for names in Bangla", async () => {
    const id = await addVisit("ডা. করিম");
    await UserModel.updateOne({ name: "Amina Begum" }, { name: "আমিনা বেগম" });
    const { response, text } = await getPdf(id);
    await UserModel.updateOne({ email: "amina.begum@example.com" }, { name: "Amina Begum" });
    expect(response.status).toBe(200);
    expect(text).toContain("amina.begum@example.com");
    expect(text).toContain("BMDC-karim");
  });

  it("gives an invoice only to the patient, and only for a paid visit", async () => {
    const id = await addVisit();
    expect((await request(app).get(`/api/appointments/${id}/invoice`)).status).toBe(401);
    expect((await call("get", `/appointments/${id}/invoice`, cookies.bashir)).status).toBe(404);
    expect((await call("get", `/appointments/${id}/invoice`, cookies.doctor)).status).toBe(403);
    await AppointmentModel.updateOne({ _id: id }, { status: "cancelled", paymentStatus: "unpaid", $unset: { payment: 1 } });
    expect((await call("get", `/appointments/${id}/invoice`)).status).toBe(409);
    expect((await call("get", "/appointments/not-an-id/invoice")).status).toBeGreaterThanOrEqual(400);
  });

  it("saves and removes doctors on the patient's own list", async () => {
    expect((await call("put", "/saved/karim")).status).toBe(200);
    expect((await call("put", "/saved/nadia")).status).toBe(200);
    expect((await call("put", "/saved/karim")).status).toBe(200);
    const { doctors } = (await call("get", "/saved")).body.data;
    expect(doctors.map(({ slug }: { slug: string }) => slug)).toEqual(["nadia", "karim"]);
    expect(doctors[0]).not.toHaveProperty("registrationNumber");
    expect((await call("get", "/saved/slugs")).body.data.slugs.sort()).toEqual(["karim", "nadia"]);
    expect((await call("get", "/saved", cookies.bashir)).body.data.doctors).toEqual([]);

    expect((await call("delete", "/saved/nadia")).status).toBe(200);
    expect((await call("delete", "/saved/nadia")).status).toBe(200);
    expect((await call("get", "/saved/slugs")).body.data.slugs).toEqual(["karim"]);
  });

  it("never shows a doctor who is not public", async () => {
    expect((await call("put", "/saved/hidden")).status).toBe(404);
    await DoctorModel.updateOne({ slug: "karim" }, { status: "suspended" });
    expect((await call("get", "/saved")).body.data.doctors).toEqual([]);
    expect((await call("get", "/saved/slugs")).body.data.slugs).toEqual([]);
    await DoctorModel.updateOne({ slug: "karim" }, { status: "approved" });
    expect((await call("get", "/saved")).body.data.doctors).toHaveLength(1);
  });

  it("is for patients only", async () => {
    expect((await request(app).get("/api/saved")).status).toBe(401);
    expect((await call("get", "/saved", cookies.doctor)).status).toBe(403);
    expect((await call("put", "/saved/karim", cookies.admin)).status).toBe(403);
  });

  it("stops at the limit", async () => {
    const ids = Array.from({ length: MAX_SAVED }, () => new mongoose.Types.ObjectId());
    await UserModel.updateOne({ name: "Bashir Ahmed" }, { savedDoctors: ids });
    const response = await call("put", "/saved/karim", cookies.bashir);
    expect(response.status).toBe(409);
    expect(response.body.message).toContain(String(MAX_SAVED));
  });
});
