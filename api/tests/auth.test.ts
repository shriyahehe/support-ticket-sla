import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { GraphQLError } from "graphql";
import { PrismaClient, Role } from "@prisma/client";
import {
  readSessionCookie,
  registerSchema,
  sessionCookie,
  signSession,
  type SafeUser,
} from "../src/auth.js";
import { requireAuth, requireRole, type GraphQLContext } from "../src/context.js";
import {
  ErrorCode,
  forbiddenError,
  invalidAssignmentError,
  invalidTransitionError,
  notFoundError,
  unauthenticatedError,
  validationError,
} from "../src/errors.js";

describe("Authentication & Authorization Helpers", () => {
  describe("registerSchema", () => {
    it("validates and normalizes registration input", () => {
      const result = registerSchema.safeParse({
        name: "  Alice Customer  ",
        email: "  Alice.Customer@Example.com  ",
        password: "securePassword123!",
      });

      assert.equal(result.success, true);
      if (result.success) {
        assert.equal(result.data.name, "Alice Customer");
        assert.equal(result.data.email, "alice.customer@example.com");
      }
    });

    it("rejects password shorter than 12 characters", () => {
      const result = registerSchema.safeParse({
        name: "Alice",
        email: "alice@example.com",
        password: "short",
      });
      assert.equal(result.success, false);
    });

    it("rejects invalid email address", () => {
      const result = registerSchema.safeParse({
        name: "Alice",
        email: "not-an-email",
        password: "securePassword123!",
      });
      assert.equal(result.success, false);
    });
  });

  describe("Session Cookie Helpers", () => {
    it("formats and reads back session cookie correctly", () => {
      const token = "mock-jwt-token-xyz";
      const cookieHeader = sessionCookie(token);

      assert.ok(cookieHeader.includes("support_session=mock-jwt-token-xyz"));
      assert.ok(cookieHeader.includes("HttpOnly"));
      assert.ok(cookieHeader.includes("SameSite=Lax"));

      const readToken = readSessionCookie(cookieHeader);
      assert.equal(readToken, token);
    });

    it("clears session cookie with Max-Age=0", () => {
      const cookieHeader = sessionCookie("", true);
      assert.ok(cookieHeader.includes("Max-Age=0"));
      assert.ok(cookieHeader.includes("support_session="));
    });

    it("handles undefined or unrelated cookie headers safely", () => {
      assert.equal(readSessionCookie(undefined), undefined);
      assert.equal(readSessionCookie("theme=dark; other_cookie=123"), undefined);
    });
  });

  describe("Authorization Guards", () => {
    const mockCustomer: SafeUser = {
      id: "user-cust-1",
      email: "cust@example.com",
      name: "Customer One",
      role: Role.CUSTOMER,
      createdAt: new Date(),
    };

    const mockAgent: SafeUser = {
      id: "user-agent-1",
      email: "agent@example.com",
      name: "Agent One",
      role: Role.AGENT,
      createdAt: new Date(),
    };

    const mockAdmin: SafeUser = {
      id: "user-admin-1",
      email: "admin@example.com",
      name: "Admin One",
      role: Role.ADMIN,
      createdAt: new Date(),
    };

    it("requireAuth returns user when authenticated", () => {
      const context = { user: mockCustomer, prisma: {} as unknown as PrismaClient };
      const user = requireAuth(context);
      assert.equal(user.id, mockCustomer.id);
    });

    it("requireAuth throws UNAUTHENTICATED error when user is null", () => {
      const context = { user: null, prisma: {} as unknown as PrismaClient };
      assert.throws(
        () => requireAuth(context),
        (err: unknown) => err instanceof GraphQLError && err.extensions?.code === ErrorCode.UNAUTHENTICATED
      );
    });

    it("requireRole allows permitted role", () => {
      const context = { user: mockAgent, prisma: {} as unknown as PrismaClient };
      const user = requireRole(context, [Role.AGENT, Role.ADMIN]);
      assert.equal(user.id, mockAgent.id);
    });

    it("requireRole throws FORBIDDEN error for unpermitted role", () => {
      const context = { user: mockCustomer, prisma: {} as unknown as PrismaClient };
      assert.throws(
        () => requireRole(context, [Role.ADMIN]),
        (err: unknown) => err instanceof GraphQLError && err.extensions?.code === ErrorCode.FORBIDDEN
      );
    });
  });

  describe("GraphQL Custom Errors", () => {
    it("constructs UNAUTHENTICATED error with status 401", () => {
      const err = unauthenticatedError("Login required");
      assert.equal(err.extensions.code, ErrorCode.UNAUTHENTICATED);
      const http = err.extensions.http as { status?: number } | undefined;
      assert.equal(http?.status, 401);
    });

    it("constructs FORBIDDEN error with status 403", () => {
      const err = forbiddenError("No access");
      assert.equal(err.extensions.code, ErrorCode.FORBIDDEN);
      const http = err.extensions.http as { status?: number } | undefined;
      assert.equal(http?.status, 403);
    });

    it("constructs NOT_FOUND error with status 404", () => {
      const err = notFoundError("Ticket not found");
      assert.equal(err.extensions.code, ErrorCode.NOT_FOUND);
      const http = err.extensions.http as { status?: number } | undefined;
      assert.equal(http?.status, 404);
    });

    it("constructs VALIDATION_ERROR with structured details", () => {
      const err = validationError("Invalid input", { field: "title" });
      assert.equal(err.extensions.code, ErrorCode.VALIDATION_ERROR);
      assert.deepEqual(err.extensions.details, { field: "title" });
    });

    it("constructs INVALID_TRANSITION error", () => {
      const err = invalidTransitionError("CLOSED", "IN_PROGRESS");
      assert.equal(err.extensions.code, ErrorCode.INVALID_TRANSITION);
      assert.ok(err.message.includes("CLOSED"));
      assert.ok(err.message.includes("IN_PROGRESS"));
    });

    it("constructs INVALID_ASSIGNMENT error", () => {
      const err = invalidAssignmentError("Assigned user must have AGENT role.");
      assert.equal(err.extensions.code, ErrorCode.INVALID_ASSIGNMENT);
    });
  });
});
