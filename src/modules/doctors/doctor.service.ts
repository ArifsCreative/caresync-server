import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { escapeRegex } from "../../utils/escape-regex.js";
import type { Clinic } from "../clinics/clinic.model.js";
import { type Department, DepartmentModel } from "../departments/department.model.js";
import { listDoctorReviews } from "../reviews/review.service.js";
import { type DoctorDay, getComingDays, hasOpenSlot } from "../slots/slot.service.js";
import { type Doctor, DoctorModel } from "./doctor.model.js";
import type { DoctorSearch } from "./doctor.schema.js";

type Filter = mongoose.QueryFilter<Doctor>;
type ListedDoctor = Omit<Doctor, "department" | "clinic"> & {
  _id: mongoose.Types.ObjectId;
  department: Department;
  clinic: Clinic;
};

// _id comes last in every order, so doctors who tie never repeat or go missing between pages.
const sortOrders: Record<DoctorSearch["sort"], Record<string, 1 | -1>> = {
  rating: { rating: -1, reviewCount: -1, _id: 1 },
  "fee-low": { fee: 1, _id: 1 },
  "fee-high": { fee: -1, _id: 1 },
  experience: { experienceYears: -1, _id: 1 },
  name: { name: 1, _id: 1 },
};

/** Words people type that say nothing about which doctor they need. */
const fillerWords = new Set(["a", "and", "best", "doctor", "doctors", "dr", "for", "in", "near", "specialist", "the"]);

function toWords(text: string): string[] {
  return text
    .split(/[\s,.]+/)
    .filter((word) => word && !fillerWords.has(word.toLowerCase()))
    .slice(0, 6);
}

/** Every word must match something about the doctor: name, city, condition or department. */
async function matchWords(text: string): Promise<Filter[]> {
  const words = toWords(text);
  if (words.length === 0) return [];
  const departments = await DepartmentModel.find().lean();

  return words.map((word) => {
    const pattern = new RegExp(escapeRegex(word), "i");
    const matching = departments.filter(({ name, specialist, conditions }) =>
      [name, specialist, ...conditions].some((value) => pattern.test(value)),
    );
    return {
      $or: [
        { name: pattern },
        { city: pattern },
        { conditions: pattern },
        { department: mongoose.trusted({ $in: matching.map(({ _id }) => _id) }) },
      ],
    };
  });
}

async function buildFilter(search: DoctorSearch): Promise<Filter | null> {
  const filter: Filter = { status: "approved" };

  if (search.department) {
    const department = await DepartmentModel.exists({ slug: search.department });
    if (!department) return null;
    filter.department = department._id;
  }
  if (search.city) filter.city = search.city;
  if (search.mode) filter.modes = search.mode;
  if (search.verified) filter.verified = true;
  if (search.minFee !== undefined || search.maxFee !== undefined) {
    filter.fee = mongoose.trusted({
      ...(search.minFee !== undefined && { $gte: search.minFee }),
      ...(search.maxFee !== undefined && { $lte: search.maxFee }),
    });
  }

  const words = search.q ? await matchWords(search.q) : [];
  if (words.length > 0) filter.$and = words;
  return filter;
}

/** The fields a doctor card needs. Lists each one, so a private field cannot slip out. */
function toCard(doctor: ListedDoctor, days: DoctorDay[]) {
  return {
    slug: doctor.slug,
    name: doctor.name,
    avatarUrl: doctor.avatarUrl ?? null,
    specialist: doctor.department.specialist,
    department: { slug: doctor.department.slug, name: doctor.department.name },
    clinic: { slug: doctor.clinic.slug, name: doctor.clinic.name },
    city: doctor.city,
    qualifications: doctor.qualifications,
    experienceYears: doctor.experienceYears,
    modes: doctor.modes,
    fee: doctor.fee,
    rating: doctor.rating,
    reviewCount: doctor.reviewCount,
    verified: doctor.verified,
    /** The first day this week with an open slot. */
    nextDay: days.find(hasOpenSlot) ?? null,
  };
}

export async function searchDoctors(search: DoctorSearch) {
  const { page, limit, sort } = search;
  const filter = await buildFilter(search);
  if (!filter) return { doctors: [], total: 0, page, pages: 0 };

  const [doctors, total] = await Promise.all([
    DoctorModel.find(filter)
      .sort(sortOrders[sort])
      .skip((page - 1) * limit)
      .limit(limit)
      .populate("department clinic")
      .lean<ListedDoctor[]>(),
    DoctorModel.countDocuments(filter),
  ]);

  const days = await getComingDays(doctors.map(({ _id }) => _id));
  return {
    doctors: doctors.map((doctor) => toCard(doctor, days.get(String(doctor._id)) ?? [])),
    total,
    page,
    pages: Math.ceil(total / limit),
  };
}

/** Cards for these doctors, in the same order. Leaves out anyone who is not public any more. */
export async function getDoctorCards(ids: mongoose.Types.ObjectId[]) {
  const doctors = await DoctorModel.find({ _id: mongoose.trusted({ $in: ids }), status: "approved" })
    .populate("department clinic")
    .lean<ListedDoctor[]>();
  const [byId, days] = [
    new Map(doctors.map((doctor) => [String(doctor._id), doctor])),
    await getComingDays(doctors.map(({ _id }) => _id)),
  ];
  return ids.flatMap((id) => {
    const doctor = byId.get(String(id));
    return doctor ? [toCard(doctor, days.get(String(id)) ?? [])] : [];
  });
}

export async function getDoctor(slug: string) {
  const doctor = await DoctorModel.findOne({ slug, status: "approved" })
    .populate("department clinic")
    .lean<ListedDoctor>();
  if (!doctor) throw new AppError(404, "We could not find this doctor.");

  const [days, reviews] = await Promise.all([getComingDays([doctor._id]), listDoctorReviews(doctor._id)]);
  const week = days.get(String(doctor._id)) ?? [];
  return {
    ...toCard(doctor, week),
    address: doctor.clinic.address,
    registrationNumber: doctor.registrationNumber,
    languages: doctor.languages,
    bio: doctor.bio,
    conditions: doctor.conditions,
    week,
    reviews,
  };
}

/** How many public doctors each department or clinic has, keyed by its id. */
export async function countApprovedDoctors(field: "department" | "clinic"): Promise<Map<string, number>> {
  const rows = await DoctorModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
    { $match: { status: "approved" } },
    { $group: { _id: `$${field}`, count: { $sum: 1 } } },
  ]);
  return new Map(rows.map(({ _id, count }) => [String(_id), count]));
}
