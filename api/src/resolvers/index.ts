import { commentResolvers } from "./comment.resolver.js";
import { ticketResolvers } from "./ticket.resolver.js";
import { userResolvers } from "./user.resolver.js";

export const resolvers = {
  Query: {
    ...userResolvers.Query,
    ...ticketResolvers.Query,
  },
  Mutation: {
    ...userResolvers.Mutation,
    ...ticketResolvers.Mutation,
    ...commentResolvers.Mutation,
  },
  User: userResolvers.User,
  Ticket: ticketResolvers.Ticket,
  TicketEvent: ticketResolvers.TicketEvent,
  Comment: commentResolvers.Comment,
};
