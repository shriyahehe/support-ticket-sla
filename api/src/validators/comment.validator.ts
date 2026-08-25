import { z } from "zod";

export const addCommentSchema = z.object({
  ticketId: z.string({ required_error: "Ticket ID is required." }).trim().min(1, "Ticket ID is required."),
  body: z
    .string({ required_error: "Comment body is required." })
    .trim()
    .min(1, "Comment body cannot be empty.")
    .max(5000, "Comment body must not exceed 5000 characters."),
});

export type AddCommentInput = z.infer<typeof addCommentSchema>;
