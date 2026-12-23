import { countApprovedDoctors } from "../doctors/doctor.service.js";
import { DepartmentModel } from "./department.model.js";

export async function listDepartments() {
  const [departments, counts] = await Promise.all([
    DepartmentModel.find().sort({ order: 1, name: 1 }).lean(),
    countApprovedDoctors("department"),
  ]);
  return departments.map(({ _id, slug, name, specialist, description, conditions }) => ({
    slug,
    name,
    specialist,
    description,
    conditions,
    doctorCount: counts.get(String(_id)) ?? 0,
  }));
}
