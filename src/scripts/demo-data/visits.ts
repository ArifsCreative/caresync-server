import type { VisitRecord } from "../../modules/appointments/appointment.model.js";

/**
 * Test logins for whoever reviews the project. The README shows them to everyone,
 * so these accounts must never hold anything private.
 */
export const demoLogins = {
  /** Belongs to the first demo doctor. */
  doctor: { email: "doctor@caresync.com", password: "Doctor@1234" },
  patient: { name: "Sadia Rahman", email: "patient@caresync.com", password: "Patient@1234", phone: "01700000000" },
};

interface DemoVisit {
  daysAgo: number;
  symptoms: string;
  record: Omit<VisitRecord, "issuedAt">;
  review?: { rating: number; comment: string };
}

/** What the demo patient has already been treated for, all by the first demo doctor. */
export const pastVisits: DemoVisit[] = [
  {
    daysAgo: 124,
    symptoms: "Headaches in the morning for two weeks. A pharmacy measured my blood pressure as 158/96.",
    record: {
      diagnosis: "High blood pressure, first visit",
      medicines: [{ name: "Amlodipine 5 mg", dose: "0+0+1", duration: "30 days", instruction: "After dinner" }],
      advice: "Eat less salt and walk for 30 minutes a day. Write down your blood pressure every morning.",
      notes: "Blood pressure 156/94 on both arms. ECG normal. Kidney function and lipid tests requested.",
    },
    review: { rating: 5, comment: "She took my blood pressure twice and explained why the salt in pickles matters." },
  },
  {
    daysAgo: 92,
    symptoms: "Follow-up. The headaches are gone, but my ankles swell in the evening.",
    record: {
      diagnosis: "High blood pressure, improving. Ankle swelling from amlodipine",
      medicines: [{ name: "Losartan 50 mg", dose: "1+0+0", duration: "60 days", instruction: "Stop amlodipine" }],
      advice: "Bring your blood pressure notes to the next visit.",
      notes: "Blood pressure 138/86. Lipid tests slightly high, kidney function normal.",
    },
  },
  {
    daysAgo: 33,
    symptoms: "Follow-up with my blood pressure notes. No swelling any more.",
    record: {
      diagnosis: "High blood pressure, well controlled",
      medicines: [{ name: "Losartan 50 mg", dose: "1+0+0", duration: "90 days", instruction: "Before breakfast" }],
      advice: "Keep walking. Come back in three months, or sooner if a reading is above 150/95.",
      notes: "Blood pressure 126/80. Average of the home readings 128/82.",
    },
  },
];

export const comingVisit = {
  symptoms: "Some readings were near 145/90 this month. I would like to check whether my dose is still right.",
};
