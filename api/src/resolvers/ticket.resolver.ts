import type { Ticket, TicketEvent, User } from "@prisma/client";
import type { SafeUser } from "../auth.js";
import { requireAuth, type GraphQLContext } from "../context.js";
import { slaService, type SlaStatus } from "../services/sla.service.js";
import {
  assignTicket,
  changeTicketStatus,
  createTicket,
  getTicketById,
  getTickets,
  updateTicket,
  type TicketConnection,
} from "../services/ticket.service.js";

export const ticketResolvers = {
  Query: {
    tickets: async (
      _parent: unknown,
      args: { filter?: unknown; pagination?: unknown },
      context: GraphQLContext
    ): Promise<TicketConnection> => {
      const user = requireAuth(context);
      return getTickets(context.prisma, user, args.filter, args.pagination);
    },
    ticket: async (
      _parent: unknown,
      args: { id: string },
      context: GraphQLContext
    ): Promise<Ticket> => {
      const user = requireAuth(context);
      return getTicketById(context.prisma, user, args.id);
    },
  },
  Mutation: {
    createTicket: async (
      _parent: unknown,
      args: { input: unknown },
      context: GraphQLContext
    ): Promise<Ticket> => {
      const user = requireAuth(context);
      return createTicket(context.prisma, user, args.input);
    },
    updateTicket: async (
      _parent: unknown,
      args: { input: unknown },
      context: GraphQLContext
    ): Promise<Ticket> => {
      const user = requireAuth(context);
      return updateTicket(context.prisma, user, args.input);
    },
    assignTicket: async (
      _parent: unknown,
      args: { input: unknown },
      context: GraphQLContext
    ): Promise<Ticket> => {
      const user = requireAuth(context);
      return assignTicket(context.prisma, user, args.input);
    },
    changeTicketStatus: async (
      _parent: unknown,
      args: { input: unknown },
      context: GraphQLContext
    ): Promise<Ticket> => {
      const user = requireAuth(context);
      return changeTicketStatus(context.prisma, user, args.input);
    },
  },
  Ticket: {
    createdAt: (parent: Ticket): string => parent.createdAt.toISOString(),
    updatedAt: (parent: Ticket): string => parent.updatedAt.toISOString(),
    dueAt: (parent: Ticket): string => parent.dueAt.toISOString(),
    firstRespondedAt: (parent: Ticket): string | null =>
      parent.firstRespondedAt ? parent.firstRespondedAt.toISOString() : null,
    resolvedAt: (parent: Ticket): string | null =>
      parent.resolvedAt ? parent.resolvedAt.toISOString() : null,
    creator: async (parent: Ticket, _args: unknown, context: GraphQLContext): Promise<SafeUser | null> => {
      return context.prisma.user.findUnique({
        where: { id: parent.creatorId },
        select: { id: true, email: true, name: true, role: true, createdAt: true },
      });
    },
    assignee: async (parent: Ticket, _args: unknown, context: GraphQLContext): Promise<SafeUser | null> => {
      if (!parent.assigneeId) return null;
      return context.prisma.user.findUnique({
        where: { id: parent.assigneeId },
        select: { id: true, email: true, name: true, role: true, createdAt: true },
      });
    },
    comments: async (parent: Ticket, _args: unknown, context: GraphQLContext) => {
      return context.prisma.comment.findMany({
        where: { ticketId: parent.id },
        orderBy: { createdAt: "asc" },
      });
    },
    events: async (parent: Ticket, _args: unknown, context: GraphQLContext) => {
      return context.prisma.ticketEvent.findMany({
        where: { ticketId: parent.id },
        orderBy: { createdAt: "asc" },
      });
    },
    slaStatus: (parent: Ticket): SlaStatus => {
      return slaService.computeSlaStatus(parent);
    },
  },
  TicketEvent: {
    createdAt: (parent: TicketEvent): string => parent.createdAt.toISOString(),
    actor: async (parent: TicketEvent, _args: unknown, context: GraphQLContext): Promise<SafeUser | null> => {
      return context.prisma.user.findUnique({
        where: { id: parent.actorId },
        select: { id: true, email: true, name: true, role: true, createdAt: true },
      });
    },
  },
};
