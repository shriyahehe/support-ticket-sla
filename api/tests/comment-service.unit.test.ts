import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PrismaClient, Role, TicketPriority, TicketStatus, type Comment, type Ticket } from "@prisma/client";
import { GraphQLError } from "graphql";
import type { SafeUser } from "../src/auth.js";
import { ErrorCode } from "../src/errors.js";
import { addComment } from "../src/services/comment.service.js";

const createdAt = new Date("2026-08-24T10:00:00.000Z");

function user(role: Role, id: string): SafeUser {
  return { id, email: `${id}@example.com`, name: id, role, createdAt };
}

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: "ticket-1", title: "Printer unavailable", description: "The third-floor printer cannot be reached.",
    priority: TicketPriority.MEDIUM, status: TicketStatus.OPEN, createdAt, updatedAt: createdAt,
    dueAt: new Date("2026-08-24T14:00:00.000Z"), firstRespondedAt: null, resolvedAt: null,
    creatorId: "customer-1", assigneeId: "agent-1", ...overrides,
  };
}

function prismaForComment(currentTicket: Ticket): { prisma: PrismaClient; ticketUpdates: unknown[]; commentCreates: unknown[] } {
  const ticketUpdates: unknown[] = [];
  const commentCreates: unknown[] = [];
  const client = {
    ticket: {
      findUnique: async (): Promise<Ticket> => currentTicket,
      update: async (input: unknown): Promise<Ticket> => { ticketUpdates.push(input); return currentTicket; },
    },
    comment: {
      create: async (input: unknown): Promise<Comment> => {
        commentCreates.push(input);
        return { id: "comment-1", body: "Investigating now.", createdAt, ticketId: "ticket-1", authorId: "agent-1" };
      },
    },
    $transaction: async <T>(callback: (tx: unknown) => Promise<T>): Promise<T> => callback(client),
  };
  return { prisma: client as unknown as PrismaClient, ticketUpdates, commentCreates };
}

describe("Comment service first-response behavior", () => {
  it("records firstRespondedAt when a staff member first responds to another user's ticket", async () => {
    const database = prismaForComment(ticket());

    await addComment(database.prisma, user(Role.AGENT, "agent-1"), { ticketId: "ticket-1", body: "Investigating now." });

    assert.equal(database.ticketUpdates.length, 1);
    assert.deepEqual(database.commentCreates, [{ data: { ticketId: "ticket-1", authorId: "agent-1", body: "Investigating now." } }]);
  });

  it("does not replace an existing first response", async () => {
    const database = prismaForComment(ticket({ firstRespondedAt: createdAt }));

    await addComment(database.prisma, user(Role.ADMIN, "admin-1"), { ticketId: "ticket-1", body: "Checking the escalation." });
    assert.equal(database.ticketUpdates.length, 0);
  });

  it("does not treat a staff member commenting on their own ticket as a first response", async () => {
    const database = prismaForComment(ticket({ creatorId: "agent-1", assigneeId: null }));

    await addComment(database.prisma, user(Role.AGENT, "agent-1"), { ticketId: "ticket-1", body: "Adding more detail." });
    assert.equal(database.ticketUpdates.length, 0);
  });

  it("prevents a customer from commenting on another customer's ticket", async () => {
    const database = prismaForComment(ticket({ creatorId: "customer-2" }));

    await assert.rejects(
      addComment(database.prisma, user(Role.CUSTOMER, "customer-1"), { ticketId: "ticket-1", body: "Please provide an update." }),
      (error: unknown) => error instanceof GraphQLError && error.extensions.code === ErrorCode.FORBIDDEN
    );
    assert.equal(database.commentCreates.length, 0);
  });
});
