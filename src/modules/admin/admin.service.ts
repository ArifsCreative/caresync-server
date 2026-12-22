import { UserModel, type UserRole } from "../users/user.model.js";

/** How many accounts each role has. */
export async function countUsersByRole(): Promise<Record<UserRole, number>> {
  const rows = await UserModel.aggregate<{ _id: UserRole; count: number }>([
    { $group: { _id: "$role", count: { $sum: 1 } } },
  ]);
  const counts: Record<UserRole, number> = { patient: 0, operator: 0, admin: 0 };
  for (const row of rows) counts[row._id] = row.count;
  return counts;
}
