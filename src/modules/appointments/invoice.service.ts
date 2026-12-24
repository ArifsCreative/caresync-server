import type mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { dhakaDate, dhakaTime, fromDhaka } from "../../utils/dhaka-time.js";
import { type Color, PAGE, PdfPage, toLatin, wrapText } from "../../utils/pdf.js";
import type { Clinic } from "../clinics/clinic.model.js";
import type { Department } from "../departments/department.model.js";
import type { Doctor } from "../doctors/doctor.model.js";
import type { Payment } from "../payments/payment.model.js";
import type { UserDocument } from "../users/user.model.js";
import { type Appointment, AppointmentModel } from "./appointment.model.js";

type InvoiceDoctor = Pick<Doctor, "qualifications" | "registrationNumber"> & { department: Department };
type PaidVisit = Omit<Appointment, "doctor" | "clinic" | "payment"> & {
  _id: mongoose.Types.ObjectId;
  doctor: InvoiceDoctor;
  clinic: Clinic;
  payment: Payment | null;
};

const ink: Color = [42, 18, 48];
const soft: Color = [99, 79, 105];
const line: Color = [201, 215, 209];
const jade: Color = [0, 112, 90];
const mist: Color = [226, 235, 231];
const sunflower: Color = [247, 185, 46];

const LEFT = 48;
const RIGHT = PAGE.width - LEFT;
const COLUMN = 290;

/** The Day Strip runs from 9 am to 9 pm. */
const DAY = { opens: 9, hours: 12 };

const longDate = (moment: Date) =>
  new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeZone: "Asia/Dhaka" }).format(moment);

function clock(moment: Date): string {
  const time = dhakaTime(moment);
  const hour = Number(time.slice(0, 2));
  return `${hour % 12 || 12}${time.slice(2)} ${hour < 12 ? "am" : "pm"}`;
}

const money = (amount: number) => `BDT ${amount.toLocaleString("en-US")}`;

function drawInvoice(visit: PaidVisit, payment: Payment, paidAt: Date, patient: { name: string; email: string }): Buffer {
  const page = new PdfPage(`CareSync invoice ${payment.transactionId}`);
  const rule = (y: number, color = line, height = 0.8) => page.box(LEFT, y, RIGHT - LEFT, height, color);

  // The logo: a cross whose bar is a day with one open slot.
  page.box(LEFT + 9, 46, 10, 28, jade);
  page.box(LEFT, 55, 28, 10, jade);
  page.box(LEFT + 15.5, 57.5, 9.5, 5, sunflower);
  page.text("CareSync", LEFT + 38, 67, { size: 20, bold: true, color: ink });
  page.text("Consultation invoice", RIGHT, 60, { size: 15, bold: true, color: ink, align: "right" });
  page.text(payment.transactionId, RIGHT, 76, { size: 9, color: soft, align: "right" });
  rule(96);

  /** A small heading with lines under it. Returns where the next thing can start. */
  function block(x: number, y: number, heading: string, main: string, details: string[]): number {
    const width = (x === LEFT ? COLUMN - 20 : RIGHT) - x;
    page.text(heading, x, y, { size: 9, color: soft });
    let next = y + 16;
    for (const text of wrapText(main, width, 12, true)) {
      page.text(text, x, next, { size: 12, bold: true, color: ink });
      next += 15;
    }
    for (const text of details.flatMap((detail) => wrapText(detail, width, 10))) {
      page.text(text, x, next, { color: ink });
      next += 14;
    }
    return next + 16;
  }

  const { doctor, clinic } = visit;
  // Names in Bangla letters cannot be printed with this font, so something else that is certain takes their place.
  const known = (...choices: string[]) => choices.map(toLatin).find((choice) => choice) ?? "";
  const people = Math.max(
    block(LEFT, 122, "Patient", known(patient.name, patient.email), [patient.email, visit.phone]),
    block(COLUMN, 122, "Doctor", known(visit.doctorName, doctor.department.specialist), [
      known(`${doctor.department.specialist}, ${doctor.qualifications}`, doctor.department.specialist),
      known(`Registration number ${doctor.registrationNumber}`),
    ]),
  );
  const details = Math.max(
    block(LEFT, people, "Appointment", longDate(visit.startsAt), [
      `${clock(visit.startsAt)} to ${clock(visit.endsAt)}, Dhaka time`,
      visit.mode === "online" ? "Online visit" : "In-person visit",
      `Booking ${String(visit._id)}`,
    ]),
    block(COLUMN, people, "Clinic", known(clinic.name), [known(clinic.address)]),
  );

  // The day of the visit, with the booked slot lit.
  const hour = (RIGHT - LEFT) / DAY.hours;
  const hoursIn = (moment: Date) =>
    (moment.getTime() - fromDhaka(dhakaDate(visit.startsAt)).getTime()) / 3_600_000 - DAY.opens;
  for (let index = 0; index < DAY.hours; index++) page.box(LEFT + index * hour, details, hour - 1.5, 16, mist);
  const [start, end] = [hoursIn(visit.startsAt), hoursIn(visit.endsAt)];
  if (start >= 0 && end <= DAY.hours) {
    page.box(LEFT + start * hour, details, Math.max((end - start) * hour - 1.5, 3), 16, sunflower);
  }
  page.text("9 am", LEFT, details + 28, { size: 8, color: soft });
  page.text("9 pm", RIGHT, details + 28, { size: 8, color: soft, align: "right" });

  let y = details + 68;
  page.text("Fee", LEFT, y, { size: 13, bold: true, color: ink });
  rule((y += 10));
  for (const [label, amount] of [
    ["Consultation fee", visit.fee],
    ["CareSync booking charge", 0],
  ] as const) {
    page.text(label, LEFT, (y += 20), { color: ink });
    page.text(money(amount), RIGHT, y, { color: ink, align: "right" });
    rule((y += 9));
  }
  page.text("Total paid", LEFT, (y += 24), { size: 14, bold: true, color: ink });
  page.text(money(payment.amount), RIGHT, y, { size: 14, bold: true, color: ink, align: "right" });

  y += 34;
  page.box(LEFT, y, RIGHT - LEFT, 76, mist);
  page.box(LEFT, y, 4, 76, jade);
  page.text("Payment confirmed", LEFT + 18, y + 22, { size: 12, bold: true, color: jade });
  const method = known(payment.method ?? "", "SSLCommerz");
  page.text(`${longDate(paidAt)}, ${clock(paidAt)}, with ${method}`, LEFT + 18, y + 40, { color: ink });
  // Sample payments from the demo data never went through SSLCommerz, so they must not claim it.
  const proof = payment.validationId ? ", confirmed by SSLCommerz" : "";
  page.text(`Transaction number ${payment.transactionId}${proof}`, LEFT + 18, y + 56, { color: ink });

  rule(780);
  page.text("CareSync is a demo site. This is a sample and not a real medical or payment document.", LEFT, 798, {
    size: 9,
    color: soft,
  });
  return page.toBuffer();
}

/** The invoice of one paid visit, for the patient who made the booking. */
export async function createInvoice(patient: UserDocument, appointmentId: string) {
  const visit = await AppointmentModel.findOne({ _id: appointmentId, patient: patient._id })
    .populate("clinic payment")
    .populate({ path: "doctor", select: "qualifications registrationNumber department", populate: "department" })
    .lean<PaidVisit | null>();
  if (!visit) throw new AppError(404, "We could not find this booking.");
  const { payment } = visit;
  if (visit.paymentStatus !== "paid" || !payment?.paidAt) {
    throw new AppError(409, "This visit has no invoice, because it is not paid.");
  }
  return {
    file: drawInvoice(visit, payment, payment.paidAt, patient),
    name: `caresync-invoice-${payment.transactionId.replace(/[^\w-]/g, "")}.pdf`,
  };
}
