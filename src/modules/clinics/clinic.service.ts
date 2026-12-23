import { countApprovedDoctors } from "../doctors/doctor.service.js";
import { ClinicModel } from "./clinic.model.js";

export async function listClinics() {
  const [clinics, counts] = await Promise.all([
    ClinicModel.find().sort({ city: 1, name: 1 }).lean(),
    countApprovedDoctors("clinic"),
  ]);
  return clinics.map(({ _id, slug, name, city, address, description }) => ({
    slug,
    name,
    city,
    address,
    description,
    doctorCount: counts.get(String(_id)) ?? 0,
  }));
}
