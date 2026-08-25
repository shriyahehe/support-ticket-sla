import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TicketPriority, TicketStatus } from "@prisma/client";
import {
  assignTicketSchema,
  changeTicketStatusSchema,
  createTicketSchema,
  paginationSchema,
  ticketFilterSchema,
  updateTicketSchema,
} from "../src/validators/ticket.validator.js";
import { addCommentSchema } from "../src/validators/comment.validator.js";

describe("Validation Schemas (Zod)", () => {
  describe("createTicketSchema", () => {
    it("accepts valid ticket input and sets default priority to MEDIUM", () => {
      const result = createTicketSchema.safeParse({
        title: "  Printer not working  ",
        description: "  Cannot connect to network printer on 3rd floor.  ",
      });

      assert.equal(result.success, true);
      if (result.success) {
        assert.equal(result.data.title, "Printer not working");
        assert.equal(result.data.description, "Cannot connect to network printer on 3rd floor.");
        assert.equal(result.data.priority, TicketPriority.MEDIUM);
      }
    });

    it("accepts valid ticket with explicit priority", () => {
      const result = createTicketSchema.safeParse({
        title: "Database Outage",
        description: "Primary database is unreachable from API servers.",
        priority: TicketPriority.URGENT,
      });

      assert.equal(result.success, true);
      if (result.success) {
        assert.equal(result.data.priority, TicketPriority.URGENT);
      }
    });

    it("rejects title shorter than 3 characters", () => {
      const result = createTicketSchema.safeParse({
        title: "ab",
        description: "Valid description text here.",
      });
      assert.equal(result.success, false);
    });

    it("rejects title longer than 200 characters", () => {
      const result = createTicketSchema.safeParse({
        title: "a".repeat(201),
        description: "Valid description text here.",
      });
      assert.equal(result.success, false);
    });

    it("rejects description shorter than 5 characters", () => {
      const result = createTicketSchema.safeParse({
        title: "Valid Title",
        description: "bad",
      });
      assert.equal(result.success, false);
    });

    it("rejects invalid priority string", () => {
      const result = createTicketSchema.safeParse({
        title: "Valid Title",
        description: "Valid description text here.",
        priority: "CRITICAL",
      });
      assert.equal(result.success, false);
    });
  });

  describe("updateTicketSchema", () => {
    it("accepts update with only title", () => {
      const result = updateTicketSchema.safeParse({
        id: "ticket-123",
        title: "Updated Title",
      });
      assert.equal(result.success, true);
    });

    it("accepts update with only priority", () => {
      const result = updateTicketSchema.safeParse({
        id: "ticket-123",
        priority: TicketPriority.HIGH,
      });
      assert.equal(result.success, true);
    });

    it("rejects update when no editable fields are provided", () => {
      const result = updateTicketSchema.safeParse({
        id: "ticket-123",
      });
      assert.equal(result.success, false);
    });

    it("rejects update without ticket ID", () => {
      const result = updateTicketSchema.safeParse({
        title: "Updated Title",
      });
      assert.equal(result.success, false);
    });
  });

  describe("assignTicketSchema", () => {
    it("accepts valid agent ID string", () => {
      const result = assignTicketSchema.safeParse({
        ticketId: "ticket-123",
        assigneeId: "user-agent-456",
      });
      assert.equal(result.success, true);
      if (result.success) {
        assert.equal(result.data.assigneeId, "user-agent-456");
      }
    });

    it("accepts explicit null to unassign", () => {
      const result = assignTicketSchema.safeParse({
        ticketId: "ticket-123",
        assigneeId: null,
      });
      assert.equal(result.success, true);
      if (result.success) {
        assert.equal(result.data.assigneeId, null);
      }
    });

    it("rejects omitted assigneeId to prevent silent accidental unassignment", () => {
      const result = assignTicketSchema.safeParse({
        ticketId: "ticket-123",
      });
      assert.equal(result.success, false);
    });

    it("rejects empty string assigneeId", () => {
      const result = assignTicketSchema.safeParse({
        ticketId: "ticket-123",
        assigneeId: "   ",
      });
      assert.equal(result.success, false);
    });
  });

  describe("changeTicketStatusSchema", () => {
    it("accepts valid status", () => {
      const result = changeTicketStatusSchema.safeParse({
        ticketId: "ticket-123",
        status: TicketStatus.IN_PROGRESS,
      });
      assert.equal(result.success, true);
    });

    it("rejects invalid status", () => {
      const result = changeTicketStatusSchema.safeParse({
        ticketId: "ticket-123",
        status: "DONE",
      });
      assert.equal(result.success, false);
    });
  });

  describe("addCommentSchema", () => {
    it("accepts valid comment body", () => {
      const result = addCommentSchema.safeParse({
        ticketId: "ticket-123",
        body: "Investigating the log traces now.",
      });
      assert.equal(result.success, true);
    });

    it("rejects empty comment body", () => {
      const result = addCommentSchema.safeParse({
        ticketId: "ticket-123",
        body: "   ",
      });
      assert.equal(result.success, false);
    });

    it("rejects comment exceeding 5000 characters", () => {
      const result = addCommentSchema.safeParse({
        ticketId: "ticket-123",
        body: "a".repeat(5001),
      });
      assert.equal(result.success, false);
    });
  });

  describe("paginationSchema", () => {
    it("accepts valid forward pagination (first + after)", () => {
      const result = paginationSchema.safeParse({
        first: 20,
        after: "eyJjcmVhdGVkQXQiOiIyMDI2LTA4LTI0VDEwOjAwOjAwLjAwMFoiLCJpZCI6InRpY2tldC0xIn0",
      });
      assert.equal(result.success, true);
    });

    it("accepts valid backward pagination (last + before)", () => {
      const result = paginationSchema.safeParse({
        last: 10,
        before: "eyJjcmVhdGVkQXQiOiIyMDI2LTA4LTI0VDEwOjAwOjAwLjAwMFoiLCJpZCI6InRpY2tldC0xIn0",
      });
      assert.equal(result.success, true);
    });

    it("rejects supplying both first and last", () => {
      const result = paginationSchema.safeParse({
        first: 10,
        last: 10,
      });
      assert.equal(result.success, false);
    });

    it("rejects combining first with before", () => {
      const result = paginationSchema.safeParse({
        first: 10,
        before: "cursor-123",
      });
      assert.equal(result.success, false);
    });

    it("rejects combining last with after", () => {
      const result = paginationSchema.safeParse({
        last: 10,
        after: "cursor-123",
      });
      assert.equal(result.success, false);
    });

    it("rejects combining after with before simultaneously", () => {
      const result = paginationSchema.safeParse({
        after: "cursor-a",
        before: "cursor-b",
      });
      assert.equal(result.success, false);
    });

    it("rejects first greater than 100", () => {
      const result = paginationSchema.safeParse({
        first: 101,
      });
      assert.equal(result.success, false);
    });
  });

  describe("ticketFilterSchema", () => {
    it("accepts all valid filter criteria", () => {
      const result = ticketFilterSchema.safeParse({
        status: TicketStatus.OPEN,
        priority: TicketPriority.HIGH,
        assigneeId: "user-123",
        creatorId: "user-456",
        slaStatus: "ON_TRACK",
        search: "network error",
      });
      assert.equal(result.success, true);
    });

    it("rejects invalid slaStatus enum value", () => {
      const result = ticketFilterSchema.safeParse({
        slaStatus: "PENDING",
      });
      assert.equal(result.success, false);
    });
  });
});
