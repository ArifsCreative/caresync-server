import mongoose from "mongoose";

export const userRoles = ["patient", "operator", "admin"] as const;
export type UserRole = (typeof userRoles)[number];

export interface User {
  name: string;
  email: string;
  /** Missing for people who only use Google. */
  passwordHash?: string;
  googleId?: string;
  role: UserRole;
  status: "active" | "suspended";
  avatarUrl?: string;
  phone?: string;
  /** What the person wants their doctors to know. A listed doctor's public text is in the Doctor profile instead. */
  bio?: string;
  /** Doctors a patient bookmarked, oldest first. */
  savedDoctors?: mongoose.Types.ObjectId[];
  /** The admin made by the seed script. No other admin can suspend this account or change its role. */
  owner?: boolean;
  /** Logins from before this moment no longer count. */
  sessionsValidFrom?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new mongoose.Schema<User>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // Left out of every query unless it is asked for by name.
    passwordHash: { type: String, select: false },
    googleId: { type: String, select: false, index: { unique: true, sparse: true } },
    role: { type: String, enum: userRoles, required: true },
    status: { type: String, enum: ["active", "suspended"], default: "active" },
    avatarUrl: { type: String },
    phone: { type: String },
    bio: { type: String, trim: true, maxlength: 600 },
    // Only the saved-doctors part needs this, so other queries leave it out.
    savedDoctors: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: "Doctor" }], default: undefined, select: false },
    owner: { type: Boolean },
    sessionsValidFrom: { type: Date },
  },
  { timestamps: true },
);

export const UserModel = mongoose.model<User>("User", userSchema);
export type UserDocument = mongoose.HydratedDocument<User>;

/** The only user fields that ever leave the server. */
export function toPublicUser(user: UserDocument) {
  return {
    id: user.id as string,
    name: user.name,
    email: user.email,
    role: user.role,
    avatarUrl: user.avatarUrl ?? null,
  };
}
