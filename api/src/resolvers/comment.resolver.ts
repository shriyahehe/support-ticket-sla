import type { Comment } from "@prisma/client";
import type { SafeUser } from "../auth.js";
import { requireAuth, type GraphQLContext } from "../context.js";
import { addComment } from "../services/comment.service.js";

export const commentResolvers = {
  Mutation: {
    addComment: async (
      _parent: unknown,
      args: { input: unknown },
      context: GraphQLContext
    ): Promise<Comment> => {
      const user = requireAuth(context);
      return addComment(context.prisma, user, args.input);
    },
  },
  Comment: {
    createdAt: (parent: Comment): string => parent.createdAt.toISOString(),
    author: async (parent: Comment, _args: unknown, context: GraphQLContext): Promise<SafeUser | null> => {
      return context.prisma.user.findUnique({
        where: { id: parent.authorId },
        select: { id: true, email: true, name: true, role: true, createdAt: true },
      });
    },
  },
};
