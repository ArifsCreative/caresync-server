import mongoose from "mongoose";
import request from "supertest";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import app from "../src/app.js";
import { ClinicModel } from "../src/modules/clinics/clinic.model.js";
import { DepartmentModel } from "../src/modules/departments/department.model.js";
import { DoctorModel } from "../src/modules/doctors/doctor.model.js";
import { TicketModel } from "../src/modules/support/ticket.model.js";
import { UserModel } from "../src/modules/users/user.model.js";
import { describeWithDatabase, loginAs } from "./helpers.js";

const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);
const PHOTO = "https://i.ibb.co/abc123/photo.jpg";

describeWithDatabase("profile and support", () => {
  const cookies = {} as Record<"amina" | "karim" | "admin", string>;
  const call = (method: "get" | "post" | "put" | "patch" | "delete", path: string, cookie = "", body?: object) =>
    request(app)[method](`/api${path}`).set("Cookie", cookie).send(body);
  const upload = (cookie: string, body = jpeg) =>
    request(app).put("/api/profile/photo").set("Cookie", cookie).set("Content-Type", "image/jpeg").send(body);
  const find = (name: string) => UserModel.findOne({ name }).lean();

  let sent: { url: string; form: FormData }[] = [];
  let reply: () => Response;

  beforeAll(async () => {
    cookies.amina = await loginAs("patient", "Amina Begum");
    cookies.karim = await loginAs("operator", "Karim Ali");
    cookies.admin = await loginAs("admin", "Main Admin");
    const department = await DepartmentModel.create({ slug: "c", name: "C", specialist: "C", description: "C" });
    const clinic = await ClinicModel.create({ slug: "t", name: "Test", city: "Dhaka", address: "Road 1", description: "A" });
    await DoctorModel.create({
      user: (await find("Karim Ali"))!._id, slug: "dr-karim", name: "Dr. Karim Ali", department: department._id, clinic: clinic._id,
      city: "Dhaka", qualifications: "MBBS", registrationNumber: "T-1", experienceYears: 5, bio: "A doctor", fee: 900, status: "approved",
    });
  });
  beforeEach(async () => {
    sent = [];
    reply = () => Response.json({ data: { url: PHOTO }, success: true });
    vi.spyOn(globalThis, "fetch").mockImplementation((url, init) => {
      sent.push({ url: String(url), form: init?.body as FormData });
      return Promise.resolve(reply());
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await mongoose.connection.collection("rate_limits").deleteMany({});
  });
  afterEach(() => vi.restoreAllMocks());

  it("needs a login", async () => {
    expect((await call("get", "/profile")).status).toBe(401);
    expect((await call("put", "/profile", "", {})).status).toBe(401);
    expect((await upload("")).status).toBe(401);
    expect((await call("get", "/support/tickets")).status).toBe(401);
  });

  it("saves the allowed fields and nothing else", async () => {
    const input = { name: "Amina Rahman", phone: "+880 1712-345678", bio: "Allergic to penicillin.", role: "admin", owner: true, email: "new@example.com", status: "suspended" };
    expect((await call("put", "/profile", cookies.amina, input)).body.data.user).toMatchObject({ name: "Amina Rahman", role: "patient" });
    expect((await call("get", "/profile", cookies.amina)).body.data.profile).toMatchObject({
      name: "Amina Rahman", phone: "01712345678", bio: "Allergic to penicillin.", email: "amina.begum@example.com", nameLocked: false,
    });
    expect(await find("Amina Rahman")).toMatchObject({ role: "patient", status: "active" });
    expect((await call("put", "/profile", cookies.amina, { ...input, phone: "123" })).status).toBe(400);
    expect((await call("put", "/profile", cookies.amina, { ...input, bio: "x".repeat(601) })).status).toBe(400);
    await call("put", "/profile", cookies.amina, { name: "Amina Begum", phone: "", bio: "" });
    expect((await call("get", "/profile", cookies.amina)).body.data.profile).toMatchObject({ phone: "", bio: "" });
  });

  it("updates a doctor's public text but not the checked name", async () => {
    const bio = "I see adults with chest pain and blood pressure that is hard to control.";
    expect((await call("put", "/profile", cookies.karim, { name: "Famous Name", phone: "", bio })).status).toBe(409);
    expect((await call("put", "/profile", cookies.karim, { name: "Karim Ali", phone: "", bio: "Short" })).status).toBe(400);
    expect((await call("put", "/profile", cookies.karim, { name: "Karim Ali", phone: "01812345678", bio })).status).toBe(200);
    const doctor = await request(app).get("/api/doctors/dr-karim");
    expect(doctor.body.data.doctor).toMatchObject({ name: "Dr. Karim Ali", bio });
    expect(JSON.stringify(doctor.body)).not.toContain("01812345678");
  });

  it("stores a photo on ImgBB and shows it on the doctor's page", async () => {
    const res = await upload(cookies.karim);
    expect(res.body.data.user.avatarUrl).toBe(PHOTO);
    expect(JSON.stringify(res.body)).not.toContain("test-imgbb-key");
    expect(sent[0]!.url).not.toContain("test-imgbb-key");
    expect(sent[0]!.form.get("key")).toBe("test-imgbb-key");
    expect((sent[0]!.form.get("image") as File).name).toBe("photo");
    expect((await request(app).get("/api/doctors/dr-karim")).body.data.doctor.avatarUrl).toBe(PHOTO);
    expect((await call("delete", "/profile/photo", cookies.karim)).body.data.user.avatarUrl).toBeNull();
    expect((await request(app).get("/api/doctors/dr-karim")).body.data.doctor.avatarUrl).toBeNull();
  });

  it("refuses files that are not photos or are too large", async () => {
    expect((await upload(cookies.amina, Buffer.from("<svg onload=alert(1)>"))).status).toBe(400);
    expect((await upload(cookies.amina, Buffer.alloc(1_100_000, 1))).status).toBe(413);
    expect(sent).toHaveLength(0);
  });

  it.each([
    ["an error", () => Response.json({ error: { message: "secret" } }, { status: 400 })],
    ["another website's address", () => Response.json({ data: { url: "https://evil.example/x.jpg" } })],
    ["a look-alike address", () => Response.json({ data: { url: "https://notibb.co/x.jpg" } })],
    ["no JSON", () => new Response("busy")],
  ])("keeps the old photo after %s", async (_name, make) => {
    reply = make;
    const res = await upload(cookies.amina);
    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).not.toContain("secret");
    expect((await find("Amina Begum"))?.avatarUrl).toBeUndefined();
  });

  it("limits uploads", async () => {
    for (let i = 0; i < 10; i++) expect((await upload(cookies.amina)).status).toBe(200);
    expect((await upload(cookies.amina)).status).toBe(429);
  });

  const message = { name: "Visitor One", email: "visitor@example.com", subject: "Refund", message: "How long does a refund take to arrive?" };

  it("takes a ticket from a visitor and lets only an admin read it", async () => {
    const res = await call("post", "/support/tickets", "", message);
    expect(res.status).toBe(201);
    expect(res.body.data.reference).toMatch(/^CS-[2-9A-Z]{8}$/);
    for (const cookie of [cookies.amina, cookies.karim]) expect((await call("get", "/admin/tickets", cookie)).status).toBe(403);
    expect((await call("get", "/support/tickets", cookies.amina)).body.data.tickets).toEqual([]);
    const { tickets } = (await call("get", "/admin/tickets?status=open", cookies.admin)).body.data;
    expect(tickets[0]).toMatchObject({ name: "Visitor One", hasAccount: false });
  });

  it("uses the account's own name and email, and shows the reply", async () => {
    await call("post", "/support/tickets", cookies.amina, { ...message, name: "Somebody Else", email: "other@example.com" });
    const { tickets } = (await call("get", "/admin/tickets?q=amina", cookies.admin)).body.data;
    expect(tickets[0]).toMatchObject({ name: "Amina Begum", email: "amina.begum@example.com", hasAccount: true });
    const update = (body: object, cookie = cookies.admin) => call("patch", `/admin/tickets/${tickets[0].id}`, cookie, body);
    expect((await update({ action: "close" }, cookies.amina)).status).toBe(403);
    expect((await update({ action: "reply", reply: "" })).status).toBe(400);
    expect((await update({ action: "reply", reply: "Refunds take up to ten days." })).status).toBe(200);
    const mine = (await call("get", "/support/tickets", cookies.amina)).body.data.tickets;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ status: "answered", reply: "Refunds take up to ten days." });
    expect((await update({ action: "close" })).status).toBe(200);
    expect((await call("patch", "/admin/tickets/6b2bbdc47c441986451ac627", cookies.admin, { action: "close" })).status).toBe(404);
  });

  it("drops spam quietly and limits messages", async () => {
    const before = await TicketModel.countDocuments();
    expect((await call("post", "/support/tickets", "", { ...message, website: "http://spam.example" })).status).toBe(201);
    expect(await TicketModel.countDocuments()).toBe(before);
    for (let i = 0; i < 4; i++) await call("post", "/support/tickets", "", message);
    expect((await call("post", "/support/tickets", "", message)).status).toBe(429);
    expect((await call("post", "/support/tickets", cookies.karim, { ...message, message: "Hi" })).status).toBe(400);
  });
});
