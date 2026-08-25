import { PrismaClient, Role } from "@prisma/client";
import type { SafeUser } from "../auth.js";
import { forbiddenError } from "../errors.js";

export async function getUsers(
  prisma: PrismaClient,
  currentUser: SafeUser,
  roleFilter?: Role
): Promise<SafeUser[]> {
  if (currentUser.role === Role.CUSTOMER) {
    throw forbiddenError("Customers are not permitted to list users.");
  }

  return prisma.user.findMany({
    where: roleFilter ? { role: roleFilter } : undefined,
    select: { id: true, email: true, name: true, role: true, createdAt: true },
    orderBy: { name: "asc" },
  });
}

export async function getUserById(
  prisma: PrismaClient,
  id: string
): Promise<SafeUser | null> {
  return prisma.user.findUnique({
    where: { id },
    select: { id: true, email: true, name: true, role: true, createdAt: true },
  });
}
