import { TicketPriority, TicketStatus } from "@prisma/client";
import { z } from "zod";

export const createTicketSchema = z.object({
  title: z
    .string({ required_error: "Title is required." })
    .trim()
    .min(3, "Title must be at least 3 characters long.")
    .max(200, "Title must not exceed 200 characters."),
  description: z
    .string({ required_error: "Description is required." })
    .trim()
    .min(5, "Description must be at least 5 characters long.")
    .max(10000, "Description must not exceed 10,000 characters."),
  priority: z.nativeEnum(TicketPriority).optional().default(TicketPriority.MEDIUM),
});

export const updateTicketSchema = z
  .object({
    id: z.string({ required_error: "Ticket ID is required." }).trim().min(1, "Ticket ID is required."),
    title: z
      .string()
      .trim()
      .min(3, "Title must be at least 3 characters long.")
      .max(200, "Title must not exceed 200 characters.")
      .optional(),
    description: z
      .string()
      .trim()
      .min(5, "Description must be at least 5 characters long.")
      .max(10000, "Description must not exceed 10,000 characters.")
      .optional(),
    priority: z.nativeEnum(TicketPriority).optional(),
  })
  .refine((data) => data.title !== undefined || data.description !== undefined || data.priority !== undefined, {
    message: "At least one field (title, description, or priority) must be provided to update.",
  });

export const assignTicketSchema = z.object({
  ticketId: z.string({ required_error: "Ticket ID is required." }).trim().min(1, "Ticket ID is required."),
  assigneeId: z
    .string({
      required_error: "assigneeId is required. Provide a valid agent ID to assign, or null to unassign.",
      invalid_type_error: "assigneeId must be a string or null.",
    })
    .trim()
    .min(1, "assigneeId cannot be an empty string.")
    .nullable(),
});

export const changeTicketStatusSchema = z.object({
  ticketId: z.string({ required_error: "Ticket ID is required." }).trim().min(1, "Ticket ID is required."),
  status: z.nativeEnum(TicketStatus, {
    errorMap: () => ({ message: "Invalid ticket status." }),
  }),
});

export const paginationSchema = z
  .object({
    first: z.number().int().positive("first must be a positive integer.").max(100, "Maximum first limit is 100.").optional(),
    after: z.string().trim().optional(),
    last: z.number().int().positive("last must be a positive integer.").max(100, "Maximum last limit is 100.").optional(),
    before: z.string().trim().optional(),
  })
  .refine((data) => !(data.first !== undefined && data.last !== undefined), {
    message: "Cannot provide both 'first' and 'last' for pagination.",
  })
  .refine((data) => !(data.first !== undefined && data.before !== undefined), {
    message: "Cannot combine 'first' with 'before'. Use 'first' with 'after' for forward pagination.",
  })
  .refine((data) => !(data.last !== undefined && data.after !== undefined), {
    message: "Cannot combine 'last' with 'after'. Use 'last' with 'before' for backward pagination.",
  })
  .refine((data) => !(data.after !== undefined && data.before !== undefined), {
    message: "Cannot provide both 'after' and 'before' cursors simultaneously.",
  });

export const slaStatusEnum = z.enum(["ON_TRACK", "AT_RISK", "BREACHED", "MET"]);
export type SlaStatusType = z.infer<typeof slaStatusEnum>;

export const ticketFilterSchema = z.object({
  status: z.nativeEnum(TicketStatus).optional(),
  priority: z.nativeEnum(TicketPriority).optional(),
  assigneeId: z.string().trim().optional(),
  creatorId: z.string().trim().optional(),
  slaStatus: slaStatusEnum.optional(),
  search: z.string().trim().max(200).optional(),
});

export type CreateTicketInput = z.infer<typeof createTicketSchema>;
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;
export type AssignTicketInput = z.infer<typeof assignTicketSchema>;
export type ChangeTicketStatusInput = z.infer<typeof changeTicketStatusSchema>;
export type PaginationInput = z.infer<typeof paginationSchema>;
export type TicketFilterInput = z.infer<typeof ticketFilterSchema>;
