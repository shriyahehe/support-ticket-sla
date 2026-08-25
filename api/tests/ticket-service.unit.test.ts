import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PrismaClient,
  Role,
  TicketEventType,
  TicketPriority,
  TicketStatus,
  type Ticket,
} from "@prisma/client";
import { GraphQLError } from "graphql";
import type { SafeUser } from "../src/auth.js";
import { ErrorCode } from "../src/errors.js";
import {
  assignTicket,
  changeTicketStatus,
  getTicketById,
  getTickets,
  updateTicket,
} from "../src/services/ticket.service.js";

const createdAt = new Date("2026-08-24T10:00:00.000Z");
const dueAt = new Date("2026-08-24T14:00:00.000Z");

function user(role: Role, id = `${role.toLowerCase()}-1`): SafeUser {
  return { id, email: `${id}@example.com`, name: id, role, createdAt };
}

function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    id: "ticket-1",
    title: "Printer unavailable",
    description: "The third-floor printer cannot be reached.",
    priority: TicketPriority.MEDIUM,
    status: TicketStatus.OPEN,
    createdAt,
    updatedAt: createdAt,
    dueAt,
    firstRespondedAt: null,
    resolvedAt: null,
    creatorId: "customer-1",
    assigneeId: "agent-1",
    ...overrides,
  };
}

function graphQLErrorCode(error: unknown, code: ErrorCode): boolean {
  return error instanceof GraphQLError && error.extensions.code === code;
}

function prismaForTicket(
  currentTicket: Ticket | null,
  options: {
    assignee?: { id: string; role: Role } | null;
    tickets?: Ticket[];
  } = {}
): { prisma: PrismaClient; updates: unknown[]; events: unknown[]; findManyArguments: unknown[] } {
  const updates: unknown[] = [];
  const events: unknown[] = [];
  const findManyArguments: unknown[] = [];
  const tickets = options.tickets ?? (currentTicket === null ? [] : [currentTicket]);
  const client = {
    ticket: {
      findUnique: async (): Promise<Ticket | null> => currentTicket,
      update: async (input: { data: Record<string, unknown> }): Promise<Ticket> => {
        updates.push(input);
        return { ...(currentTicket ?? ticket()), ...input.data } as Ticket;
      },
      findMany: async (input: unknown): Promise<Ticket[]> => {
        findManyArguments.push(input);
        return tickets;
      },
      count: async (): Promise<number> => tickets.length,
    },
    user: {
      findUnique: async (): Promise<{ id: string; role: Role } | null> => options.assignee ?? null,
    },
    ticketEvent: {
      create: async (input: unknown): Promise<unknown> => {
        events.push(input);
        return input;
      },
    },
    $transaction: async <T>(callback: (tx: unknown) => Promise<T>): Promise<T> => callback(client),
  };

  return { prisma: client as unknown as PrismaClient, updates, events, findManyArguments };
}

describe("Ticket service business rules", () => {
  describe("authorization", () => {
    it("prevents a customer from reading another customer's ticket", async () => {
      const database = prismaForTicket(ticket({ creatorId: "customer-2" }));

      await assert.rejects(
        getTicketById(database.prisma, user(Role.CUSTOMER), "ticket-1"),
        (error: unknown) => graphQLErrorCode(error, ErrorCode.FORBIDDEN)
      );
    });

    it("allows an agent to read a ticket they created even when unassigned", async () => {
      const database = prismaForTicket(ticket({ creatorId: "agent-1", assigneeId: null }));

      const result = await getTicketById(database.prisma, user(Role.AGENT), "ticket-1");
      assert.equal(result.id, "ticket-1");
    });

    it("limits customer updates to their own OPEN tickets and disallows priority changes", async () => {
      const database = prismaForTicket(ticket());

      await assert.rejects(
        updateTicket(database.prisma, user(Role.CUSTOMER), { id: "ticket-1", priority: TicketPriority.HIGH }),
        (error: unknown) => graphQLErrorCode(error, ErrorCode.FORBIDDEN)
      );
      assert.equal(database.updates.length, 0);
    });

    it("allows an assigned agent to update a ticket", async () => {
      const database = prismaForTicket(ticket());

      const result = await updateTicket(database.prisma, user(Role.AGENT), { id: "ticket-1", title: "Printer offline" });
      assert.equal(result.title, "Printer offline");
      assert.equal(database.updates.length, 1);
    });
  });

  describe("assignment and unassignment", () => {
    it("rejects assignment attempts by non-admin users before reading the ticket", async () => {
      const database = prismaForTicket(ticket());

      await assert.rejects(
        assignTicket(database.prisma, user(Role.AGENT), { ticketId: "ticket-1", assigneeId: "agent-2" }),
        (error: unknown) => graphQLErrorCode(error, ErrorCode.FORBIDDEN)
      );
      assert.equal(database.events.length, 0);
    });

    it("requires a selected assignee to have the AGENT role", async () => {
      const database = prismaForTicket(ticket({ assigneeId: null }), { assignee: { id: "customer-2", role: Role.CUSTOMER } });

      await assert.rejects(
        assignTicket(database.prisma, user(Role.ADMIN), { ticketId: "ticket-1", assigneeId: "customer-2" }),
        (error: unknown) => graphQLErrorCode(error, ErrorCode.INVALID_ASSIGNMENT)
      );
    });

    it("assigns an agent and records an ASSIGNED event", async () => {
      const database = prismaForTicket(ticket({ assigneeId: null }), { assignee: { id: "agent-2", role: Role.AGENT } });

      await assignTicket(database.prisma, user(Role.ADMIN), { ticketId: "ticket-1", assigneeId: "agent-2" });
      assert.deepEqual(database.updates, [{ where: { id: "ticket-1" }, data: { assigneeId: "agent-2" } }]);
      assert.deepEqual(database.events, [{ data: {
        ticketId: "ticket-1", type: TicketEventType.ASSIGNED, fromValue: null, toValue: "agent-2", actorId: "admin-1",
      } }]);
    });

    it("does not write when assigning the already assigned agent", async () => {
      const database = prismaForTicket(ticket({ assigneeId: "agent-2" }), { assignee: { id: "agent-2", role: Role.AGENT } });

      await assignTicket(database.prisma, user(Role.ADMIN), { ticketId: "ticket-1", assigneeId: "agent-2" });
      assert.equal(database.updates.length, 0);
      assert.equal(database.events.length, 0);
    });

    it("unassigns an agent and records an UNASSIGNED event", async () => {
      const database = prismaForTicket(ticket({ assigneeId: "agent-2" }));

      await assignTicket(database.prisma, user(Role.ADMIN), { ticketId: "ticket-1", assigneeId: null });
      assert.deepEqual(database.updates, [{ where: { id: "ticket-1" }, data: { assigneeId: null } }]);
      assert.deepEqual(database.events, [{ data: {
        ticketId: "ticket-1", type: TicketEventType.UNASSIGNED, fromValue: "agent-2", toValue: null, actorId: "admin-1",
      } }]);
    });
  });

  describe("lifecycle", () => {
    it("rejects a customer's transition from CLOSED before lifecycle validation", async () => {
      const database = prismaForTicket(ticket({ status: TicketStatus.CLOSED, assigneeId: null }));

      await assert.rejects(
        changeTicketStatus(database.prisma, user(Role.CUSTOMER), { ticketId: "ticket-1", status: TicketStatus.OPEN }),
        (error: unknown) => graphQLErrorCode(error, ErrorCode.FORBIDDEN)
      );
      assert.equal(database.updates.length, 0);
      assert.equal(database.events.length, 0);
    });

    it("permits an assigned agent to resolve a ticket and records the status event", async () => {
      const database = prismaForTicket(ticket({ status: TicketStatus.IN_PROGRESS }));

      const result = await changeTicketStatus(database.prisma, user(Role.AGENT), { ticketId: "ticket-1", status: TicketStatus.RESOLVED });
      assert.equal(result.status, TicketStatus.RESOLVED);
      assert.equal(database.updates.length, 1);
      assert.deepEqual(database.events, [{ data: {
        ticketId: "ticket-1", type: TicketEventType.STATUS_CHANGED, fromValue: TicketStatus.IN_PROGRESS, toValue: TicketStatus.RESOLVED, actorId: "agent-1",
      } }]);
    });

    it("rejects a customer's same-status mutation without writing", async () => {
      const database = prismaForTicket(ticket({ status: TicketStatus.OPEN }));

      await assert.rejects(
        changeTicketStatus(database.prisma, user(Role.CUSTOMER), { ticketId: "ticket-1", status: TicketStatus.OPEN }),
        (error: unknown) => graphQLErrorCode(error, ErrorCode.FORBIDDEN)
      );
      assert.equal(database.updates.length, 0);
      assert.equal(database.events.length, 0);
    });
  });

  describe("ticket query filtering", () => {
    it("applies agent ownership plus status, priority, and search filters", async () => {
      const database = prismaForTicket(ticket(), { tickets: [ticket()] });

      await getTickets(database.prisma, user(Role.AGENT), {
        status: TicketStatus.OPEN,
        priority: TicketPriority.HIGH,
        search: "printer",
        creatorId: "ignored-for-agent",
      }, { first: 10 });

      assert.deepEqual(database.findManyArguments[0], {
        where: {
          assigneeId: "agent-1",
          status: TicketStatus.OPEN,
          priority: TicketPriority.HIGH,
          OR: [
            { title: { contains: "printer", mode: "insensitive" } },
            { description: { contains: "printer", mode: "insensitive" } },
          ],
        },
        take: 11,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      });
    });

    it("uses an admin's creator and assignee filters", async () => {
      const database = prismaForTicket(ticket(), { tickets: [ticket()] });

      await getTickets(database.prisma, user(Role.ADMIN), { creatorId: "customer-2", assigneeId: "agent-2" }, {});

      const firstCall = database.findManyArguments[0] as { where: unknown };
      assert.deepEqual(firstCall.where, { creatorId: "customer-2", assigneeId: "agent-2" });
    });
  });
});
