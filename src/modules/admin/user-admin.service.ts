import mongoose from "mongoose";
import { AppError } from "../../utils/app-error.js";
import { escapeRegex } from "../../utils/escape-regex.js";
import { AppointmentModel } from "../appointments/appointment.model.js";
import { DoctorModel } from "../doctors/doctor.model.js";
import { type User, type UserDocument, UserModel, type UserRole } from "../users/user.model.js";
import { PAGE_SIZE, type UserListInput } from "./admin.schema.js";

type Id = mongoose.Types.ObjectId;

const roleNames: Record<UserRole, string> = { patient: "a patient", operator: "a doctor", admin: "an admin" };

export async function listUsers({ q, role, status, page }: UserListInput) {
  const filter: mongoose.QueryFilter<User> = {};
  if (role) filter.role = role;
  if (status) filter.status = status;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ name: pattern }, { email: pattern }];
  }
  const [users, total] = await Promise.all([
    UserModel.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .lean(),
    UserModel.countDocuments(filter),
  ]);
  return {
    users: users.map((user) => ({
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      status: user.status,
      avatarUrl: user.avatarUrl ?? null,
      owner: user.owner === true,
      joinedAt: user.createdAt,
    })),
    total,
    page,
    pages: Math.ceil(total / PAGE_SIZE),
  };
}

/** Nobody can lock themselves out, and the owner's account is safe from every other admin. */
async function findChangeable(admin: UserDocument, userId: string): Promise<UserDocument> {
  const user = await UserModel.findById(userId);
  if (!user) throw new AppError(404, "We could not find this account.");
  if (user._id.equals(admin._id)) throw new AppError(409, "You cannot change your own account here.");
  if (user.owner) throw new AppError(403, "This is the owner's account, so it cannot be changed here.");
  return user;
}

/** Paid visits ahead of this person, both as a patient and as a doctor. */
async function countVisitsAhead(user: Id): Promise<number> {
  const doctor = await DoctorModel.findOne({ user }).select("_id").lean();
  return AppointmentModel.countDocuments({
    $or: [{ patient: user }, ...(doctor ? [{ doctor: doctor._id }] : [])],
    paymentStatus: "paid",
    status: mongoose.trusted({ $in: ["confirmed", "in-progress"] }),
    endsAt: mongoose.trusted({ $gt: new Date() }),
  });
}

/** Takes a doctor off the site while their account cannot work, and brings them back afterwards. */
export async function syncListing(user: Id): Promise<void> {
  const canWork = await UserModel.exists({ _id: user, role: "operator", status: "active" });
  await DoctorModel.updateOne(
    { user, status: canWork ? "suspended" : "approved" },
    { status: canWork ? "approved" : "suspended" },
  );
}

export async function setRole(admin: UserDocument, userId: string, role: UserRole): Promise<string> {
  const user = await findChangeable(admin, userId);
  if (user.role === role) return `${user.name} is already ${roleNames[role]}.`;
  const ahead = await countVisitsAhead(user._id);
  // Their dashboard changes with the role, so they would lose sight of these visits.
  if (ahead > 0) {
    throw new AppError(409, `${user.name} still has paid visits ahead (${ahead}). Change the role after them.`);
  }
  await UserModel.updateOne({ _id: user._id }, { role }, { runValidators: true });
  await syncListing(user._id);
  return `${user.name} is now ${roleNames[role]}.`;
}

export async function setAccountStatus(admin: UserDocument, userId: string, status: User["status"]): Promise<string> {
  const user = await findChangeable(admin, userId);
  await UserModel.updateOne({ _id: user._id }, { status }, { runValidators: true });
  await syncListing(user._id);
  if (status === "active") return `${user.name} can use CareSync again.`;
  const ahead = await countVisitsAhead(user._id);
  return ahead > 0
    ? `${user.name} is suspended. Paid visits still ahead: ${ahead}. Check them under Bookings.`
    : `${user.name} is suspended.`;
}
