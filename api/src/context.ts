import { type PrismaClient, Role } from "@prisma/client";
import type { SafeUser } from "./auth.js";
import { forbiddenError, unauthenticatedError } from "./errors.js";

export interface GraphQLContext {
  user: SafeUser | null;
  prisma: PrismaClient;
  setCookie?: (cookieValue: string) => void;
}

export function requireAuth(context: GraphQLContext): SafeUser {
  if (!context.user) {
    throw unauthenticatedError();
  }
  return context.user;
}

export function requireRole(context: GraphQLContext, allowedRoles: readonly Role[]): SafeUser {
  const user = requireAuth(context);
  if (!allowedRoles.includes(user.role)) {
    throw forbiddenError(`Access denied. Requires one of: ${allowedRoles.join(", ")}.`);
  }
  return user;
}
