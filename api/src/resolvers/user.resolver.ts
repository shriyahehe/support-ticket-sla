import { Role, type User } from "@prisma/client";
import { ZodError } from "zod";
import { authenticate, createUser, sessionCookie, signSession, type SafeUser } from "../auth.js";
import { requireAuth, type GraphQLContext } from "../context.js";
import { unauthenticatedError, validationError } from "../errors.js";
import { getUsers } from "../services/user.service.js";

export const userResolvers = {
  Query: {
    me: (_parent: unknown, _args: Record<string, never>, context: GraphQLContext): SafeUser | null => {
      return requireAuth(context);
    },
    users: async (
      _parent: unknown,
      args: { role?: Role },
      context: GraphQLContext
    ): Promise<SafeUser[]> => {
      const user = requireAuth(context);
      return getUsers(context.prisma, user, args.role);
    },
  },
  Mutation: {
    register: async (
      _parent: unknown,
      args: { input: unknown },
      context: GraphQLContext
    ): Promise<SafeUser> => {
      let user: SafeUser;
      try {
        user = await createUser(args.input);
      } catch (error: unknown) {
        if (error instanceof ZodError) {
          throw validationError("Invalid registration input.", error.flatten());
        }
        if (error instanceof Error && error.message === "An account with that email already exists.") {
          throw validationError("An account with that email already exists.");
        }
        throw error;
      }
      if (context.setCookie) {
        const token = await signSession(user.id);
        context.setCookie(sessionCookie(token));
      }
      return user;
    },
    login: async (
      _parent: unknown,
      args: { input: unknown },
      context: GraphQLContext
    ): Promise<SafeUser> => {
      let user: SafeUser;
      try {
        user = await authenticate(args.input);
      } catch (error: unknown) {
        if (error instanceof ZodError) {
          throw validationError("Invalid login input.", error.flatten());
        }
        throw unauthenticatedError("Invalid email or password.");
      }
      if (context.setCookie) {
        const token = await signSession(user.id);
        context.setCookie(sessionCookie(token));
      }
      return user;
    },
    logout: (
      _parent: unknown,
      _args: Record<string, never>,
      context: GraphQLContext
    ): boolean => {
      if (context.setCookie) {
        context.setCookie(sessionCookie("", true));
      }
      return true;
    },
  },
  User: {
    createdAt: (parent: SafeUser | User): string => {
      return parent.createdAt instanceof Date ? parent.createdAt.toISOString() : new Date(parent.createdAt).toISOString();
    },
  },
};
