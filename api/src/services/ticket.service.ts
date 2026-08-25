import { PrismaClient, Prisma, Role, TicketPriority, TicketStatus, TicketEventType, type Ticket } from "@prisma/client";
import type { SafeUser } from "../auth.js";
import {
  forbiddenError,
  invalidAssignmentError,
  invalidTransitionError,
  notFoundError,
  validationError,
} from "../errors.js";
import { decodeCursor, encodeCursor } from "./pagination.js";
import { slaService } from "./sla.service.js";
import {
  assignTicketSchema,
  changeTicketStatusSchema,
  createTicketSchema,
  paginationSchema,
  ticketFilterSchema,
  updateTicketSchema,
} from "../validators/ticket.validator.js";

export const ALLOWED_STATUS_TRANSITIONS: Readonly<Record<TicketStatus, readonly TicketStatus[]>> = {
  [TicketStatus.OPEN]: [TicketStatus.IN_PROGRESS, TicketStatus.RESOLVED, TicketStatus.CLOSED],
  [TicketStatus.IN_PROGRESS]: [TicketStatus.OPEN, TicketStatus.RESOLVED, TicketStatus.CLOSED],
  [TicketStatus.RESOLVED]: [TicketStatus.IN_PROGRESS, TicketStatus.CLOSED],
  [TicketStatus.CLOSED]: [],
};

export interface TicketEdge {
  cursor: string;
  node: Ticket;
}

export interface TicketConnection {
  edges: TicketEdge[];
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
  };
  totalCount: number;
}

export async function createTicket(
  prisma: PrismaClient,
  currentUser: SafeUser,
  rawInput: unknown
): Promise<Ticket> {
  const result = createTicketSchema.safeParse(rawInput);
  if (!result.success) {
    throw validationError("Invalid ticket input.", result.error.flatten());
  }

  const { title, description, priority } = result.data;
  const now = new Date();
  const dueAt = slaService.calculateDueAt(now, priority);

  return prisma.ticket.create({
    data: {
      title,
      description,
      priority,
      status: TicketStatus.OPEN,
      createdAt: now,
      dueAt,
      creatorId: currentUser.id,
    },
  });
}

export async function updateTicket(
  prisma: PrismaClient,
  currentUser: SafeUser,
  rawInput: unknown
): Promise<Ticket> {
  const result = updateTicketSchema.safeParse(rawInput);
  if (!result.success) {
    throw validationError("Invalid update ticket input.", result.error.flatten());
  }

  const { id, title, description, priority } = result.data;
  const ticket = await prisma.ticket.findUnique({ where: { id } });
  if (!ticket) {
    throw notFoundError(`Ticket with ID '${id}' not found.`);
  }

  if (currentUser.role === Role.CUSTOMER) {
    if (ticket.creatorId !== currentUser.id) {
      throw forbiddenError("You can only update your own tickets.");
    }
    if (ticket.status !== TicketStatus.OPEN) {
      throw forbiddenError("Customers can only update tickets that are OPEN.");
    }
    if (priority !== undefined) {
      throw forbiddenError("Customers cannot change ticket priority.");
    }
  } else if (currentUser.role === Role.AGENT) {
    if (ticket.assigneeId !== currentUser.id && ticket.creatorId !== currentUser.id) {
      throw forbiddenError("Agents can only update tickets assigned to them.");
    }
  }

  let newDueAt = ticket.dueAt;
  if (priority && priority !== ticket.priority && ticket.status !== TicketStatus.RESOLVED && ticket.status !== TicketStatus.CLOSED) {
    newDueAt = slaService.calculateDueAt(ticket.createdAt, priority);
  }

  return prisma.ticket.update({
    where: { id },
    data: {
      ...(title !== undefined ? { title } : {}),
      ...(description !== undefined ? { description } : {}),
      ...(priority !== undefined ? { priority, dueAt: newDueAt } : {}),
    },
  });
}

export async function assignTicket(
  prisma: PrismaClient,
  currentUser: SafeUser,
  rawInput: unknown
): Promise<Ticket> {
  if (currentUser.role !== Role.ADMIN) {
    throw forbiddenError("Only administrators can assign or unassign tickets.");
  }

  const result = assignTicketSchema.safeParse(rawInput);
  if (!result.success) {
    throw validationError("Invalid assignment input.", result.error.flatten());
  }

  const { ticketId, assigneeId } = result.data;
  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
  if (!ticket) {
    throw notFoundError(`Ticket with ID '${ticketId}' not found.`);
  }

  if (assigneeId !== null) {
    const assignee = await prisma.user.findUnique({ where: { id: assigneeId } });
    if (!assignee) {
      throw notFoundError(`Assignee user with ID '${assigneeId}' not found.`);
    }
    if (assignee.role !== Role.AGENT) {
      throw invalidAssignmentError("Assigned user must have the AGENT role.");
    }

    if (ticket.assigneeId === assigneeId) {
      return ticket;
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.update({
        where: { id: ticketId },
        data: { assigneeId },
      });

      await tx.ticketEvent.create({
        data: {
          ticketId,
          type: TicketEventType.ASSIGNED,
          fromValue: ticket.assigneeId,
          toValue: assigneeId,
          actorId: currentUser.id,
        },
      });

      return updated;
    });
  }

  // Explicit assigneeId === null: Unassign ticket
  if (ticket.assigneeId === null) {
    return ticket;
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.ticket.update({
      where: { id: ticketId },
      data: { assigneeId: null },
    });

    await tx.ticketEvent.create({
      data: {
        ticketId,
        type: TicketEventType.UNASSIGNED,
        fromValue: ticket.assigneeId,
        toValue: null,
        actorId: currentUser.id,
      },
    });

    return updated;
  });
}

export async function changeTicketStatus(
  prisma: PrismaClient,
  currentUser: SafeUser,
  rawInput: unknown
): Promise<Ticket> {
  const result = changeTicketStatusSchema.safeParse(rawInput);
  if (!result.success) {
    throw validationError("Invalid status change input.", result.error.flatten());
  }

  const { ticketId, status: newStatus } = result.data;
  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
  if (!ticket) {
    throw notFoundError(`Ticket with ID '${ticketId}' not found.`);
  }

  if (currentUser.role === Role.CUSTOMER) {
    throw forbiddenError("Customers are not permitted to change ticket status.");
  }

  if (currentUser.role === Role.AGENT) {
    const isAssigned = ticket.assigneeId === currentUser.id;
    if (!isAssigned) {
      throw forbiddenError("Agents can only change the status of tickets assigned to them.");
    }
  }

  if (ticket.status === newStatus) {
    return ticket;
  }

  const allowed = ALLOWED_STATUS_TRANSITIONS[ticket.status];
  if (!allowed.includes(newStatus)) {
    throw invalidTransitionError(ticket.status, newStatus);
  }

  const now = new Date();
  let resolvedAt = ticket.resolvedAt;
  if (newStatus === TicketStatus.RESOLVED) {
    resolvedAt = now;
  } else if (ticket.status === TicketStatus.RESOLVED) {
    resolvedAt = null;
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.ticket.update({
      where: { id: ticketId },
      data: {
        status: newStatus,
        resolvedAt,
      },
    });

    await tx.ticketEvent.create({
      data: {
        ticketId,
        type: TicketEventType.STATUS_CHANGED,
        fromValue: ticket.status,
        toValue: newStatus,
        actorId: currentUser.id,
      },
    });

    return updated;
  });
}

export async function getTicketById(
  prisma: PrismaClient,
  currentUser: SafeUser,
  id: string
): Promise<Ticket> {
  const ticket = await prisma.ticket.findUnique({ where: { id } });
  if (!ticket) {
    throw notFoundError(`Ticket with ID '${id}' not found.`);
  }

  if (currentUser.role === Role.CUSTOMER && ticket.creatorId !== currentUser.id) {
    throw forbiddenError("You do not have permission to view this ticket.");
  }

  if (currentUser.role === Role.AGENT && ticket.assigneeId !== currentUser.id && ticket.creatorId !== currentUser.id) {
    throw forbiddenError("Agents can only access tickets assigned to them.");
  }

  return ticket;
}

export async function getTickets(
  prisma: PrismaClient,
  currentUser: SafeUser,
  rawFilter: unknown,
  rawPagination: unknown
): Promise<TicketConnection> {
  const filterParsed = ticketFilterSchema.safeParse(rawFilter ?? {});
  if (!filterParsed.success) {
    throw validationError("Invalid filter parameters.", filterParsed.error.flatten());
  }

  const paginationParsed = paginationSchema.safeParse(rawPagination ?? {});
  if (!paginationParsed.success) {
    throw validationError("Invalid pagination parameters.", paginationParsed.error.flatten());
  }

  const filter = filterParsed.data;
  const pagination = paginationParsed.data;

  const where: Prisma.TicketWhereInput = {};

  if (currentUser.role === Role.CUSTOMER) {
    where.creatorId = currentUser.id;
  } else if (currentUser.role === Role.AGENT) {
    where.assigneeId = currentUser.id;
  } else if (currentUser.role === Role.ADMIN) {
    if (filter.creatorId) where.creatorId = filter.creatorId;
    if (filter.assigneeId) where.assigneeId = filter.assigneeId;
  }

  if (filter.status) where.status = filter.status;
  if (filter.priority) where.priority = filter.priority;

  if (filter.search) {
    where.OR = [
      { title: { contains: filter.search, mode: "insensitive" } },
      { description: { contains: filter.search, mode: "insensitive" } },
    ];
  }

  const now = new Date();

  // Coarse database filter when SLA status is requested to optimize DB query
  if (filter.slaStatus) {
    switch (filter.slaStatus) {
      case "MET":
        where.status = { in: [TicketStatus.RESOLVED, TicketStatus.CLOSED] };
        break;
      case "BREACHED":
        where.OR = [
          { status: { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] }, dueAt: { lt: now } },
          { status: { in: [TicketStatus.RESOLVED, TicketStatus.CLOSED] } },
        ];
        break;
      case "AT_RISK":
        where.status = { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] };
        where.dueAt = { gte: now };
        break;
      case "ON_TRACK":
        where.status = { in: [TicketStatus.OPEN, TicketStatus.IN_PROGRESS] };
        where.dueAt = { gt: now };
        break;
    }
  }

  const limit = pagination.first ?? pagination.last ?? 20;
  const isForward = !pagination.last;

  const cursorFilter: Prisma.TicketWhereInput = {};
  if (pagination.after) {
    const cursor = decodeCursor(pagination.after);
    const cursorDate = new Date(cursor.createdAt);
    cursorFilter.OR = [
      { createdAt: { lt: cursorDate } },
      { createdAt: cursorDate, id: { lt: cursor.id } },
    ];
  } else if (pagination.before) {
    const cursor = decodeCursor(pagination.before);
    const cursorDate = new Date(cursor.createdAt);
    cursorFilter.OR = [
      { createdAt: { gt: cursorDate } },
      { createdAt: cursorDate, id: { gt: cursor.id } },
    ];
  }

  const finalWhere: Prisma.TicketWhereInput = {
    ...where,
    ...(cursorFilter.OR ? { AND: [cursorFilter] } : {}),
  };

  const orderBy: Prisma.TicketOrderByWithRelationInput[] = isForward
    ? [{ createdAt: "desc" }, { id: "desc" }]
    : [{ createdAt: "asc" }, { id: "asc" }];

  let results: Ticket[];
  let hasMore = false;
  let totalCount = 0;

  if (filter.slaStatus) {
    const targetSla = filter.slaStatus;

    // Fetch matching records in batches to evaluate exact dynamic SLA status without loading the entire DB
    const batchSize = Math.max(limit * 2, 50);
    const matchedTickets: Ticket[] = [];
    let skip = 0;
    let keepScanning = true;

    while (keepScanning) {
      const candidates = await prisma.ticket.findMany({
        where: finalWhere,
        take: batchSize,
        skip,
        orderBy,
      });

      if (candidates.length === 0) {
        break;
      }

      for (const candidate of candidates) {
        const computed = slaService.computeSlaStatus(candidate, now);
        if (computed === targetSla) {
          if (matchedTickets.length < limit + 1) {
            matchedTickets.push(candidate);
          }
        }
      }

      if (matchedTickets.length > limit || candidates.length < batchSize) {
        keepScanning = false;
      } else {
        skip += candidates.length;
      }
    }

    hasMore = matchedTickets.length > limit;
    const rawResults = hasMore ? matchedTickets.slice(0, limit) : matchedTickets;
    results = isForward ? rawResults : rawResults.reverse();

    // Compute totalCount for the active SLA filter
    const allCandidates = await prisma.ticket.findMany({
      where,
      select: {
        id: true,
        createdAt: true,
        dueAt: true,
        priority: true,
        firstRespondedAt: true,
        resolvedAt: true,
        status: true,
      },
    });
    totalCount = allCandidates.filter((c) => slaService.computeSlaStatus(c, now) === targetSla).length;
  } else {
    const items = await prisma.ticket.findMany({
      where: finalWhere,
      take: limit + 1,
      orderBy,
    });

    hasMore = items.length > limit;
    const rawResults = hasMore ? items.slice(0, limit) : items;
    results = isForward ? rawResults : rawResults.reverse();
    totalCount = await prisma.ticket.count({ where });
  }

  const edges: TicketEdge[] = results.map((ticket) => ({
    cursor: encodeCursor(ticket.createdAt, ticket.id),
    node: ticket,
  }));

  const hasNextPage = isForward ? hasMore : Boolean(pagination.before);
  const hasPreviousPage = isForward ? Boolean(pagination.after) : hasMore;

  return {
    edges,
    pageInfo: {
      hasNextPage,
      hasPreviousPage,
      startCursor: edges.length > 0 ? edges[0].cursor : null,
      endCursor: edges.length > 0 ? edges[edges.length - 1].cursor : null,
    },
    totalCount,
  };
}
