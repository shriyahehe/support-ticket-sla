import { PrismaClient, Role, type Comment } from "@prisma/client";
import type { SafeUser } from "../auth.js";
import { forbiddenError, notFoundError, validationError } from "../errors.js";
import { addCommentSchema } from "../validators/comment.validator.js";

export async function addComment(
  prisma: PrismaClient,
  currentUser: SafeUser,
  rawInput: unknown
): Promise<Comment> {
  const result = addCommentSchema.safeParse(rawInput);
  if (!result.success) {
    throw validationError("Invalid comment input.", result.error.flatten());
  }

  const { ticketId, body } = result.data;
  const ticket = await prisma.ticket.findUnique({ where: { id: ticketId } });
  if (!ticket) {
    throw notFoundError(`Ticket with ID '${ticketId}' not found.`);
  }

  if (currentUser.role === Role.CUSTOMER && ticket.creatorId !== currentUser.id) {
    throw forbiddenError("Customers can only comment on their own tickets.");
  }

  if (currentUser.role === Role.AGENT && ticket.assigneeId !== currentUser.id && ticket.creatorId !== currentUser.id) {
    throw forbiddenError("Agents can only comment on tickets assigned to them.");
  }

  const isStaffResponse = (currentUser.role === Role.AGENT || currentUser.role === Role.ADMIN) && ticket.creatorId !== currentUser.id;
  const isFirstResponse = isStaffResponse && ticket.firstRespondedAt === null;

  return prisma.$transaction(async (tx) => {
    if (isFirstResponse) {
      await tx.ticket.update({
        where: { id: ticketId },
        data: { firstRespondedAt: new Date() },
      });
    }

    return tx.comment.create({
      data: {
        ticketId,
        authorId: currentUser.id,
        body,
      },
    });
  });
}
