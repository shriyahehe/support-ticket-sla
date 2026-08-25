import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TicketStatus } from "@prisma/client";
import { ALLOWED_STATUS_TRANSITIONS } from "../src/services/ticket.service.js";
import { decodeCursor, encodeCursor } from "../src/services/pagination.js";
import { GraphQLError } from "graphql";
import { ErrorCode } from "../src/errors.js";

describe("Ticket Lifecycle Transitions & Pagination Cursor Encoding", () => {
  describe("State Transition Matrix", () => {
    it("allows valid transitions from OPEN", () => {
      const allowed = ALLOWED_STATUS_TRANSITIONS[TicketStatus.OPEN];
      assert.deepEqual(allowed, [
        TicketStatus.IN_PROGRESS,
        TicketStatus.RESOLVED,
        TicketStatus.CLOSED,
      ]);
    });

    it("allows valid transitions from IN_PROGRESS", () => {
      const allowed = ALLOWED_STATUS_TRANSITIONS[TicketStatus.IN_PROGRESS];
      assert.deepEqual(allowed, [
        TicketStatus.OPEN,
        TicketStatus.RESOLVED,
        TicketStatus.CLOSED,
      ]);
    });

    it("allows reopening or closing from RESOLVED", () => {
      const allowed = ALLOWED_STATUS_TRANSITIONS[TicketStatus.RESOLVED];
      assert.deepEqual(allowed, [TicketStatus.IN_PROGRESS, TicketStatus.CLOSED]);
    });

    it("marks CLOSED as terminal with no allowed transitions", () => {
      const allowed = ALLOWED_STATUS_TRANSITIONS[TicketStatus.CLOSED];
      assert.deepEqual(allowed, []);
    });
  });

  describe("Cursor-Based Pagination Encoding/Decoding", () => {
    it("encodes and decodes valid composite cursor accurately", () => {
      const createdAt = new Date("2026-08-24T14:30:00.000Z");
      const id = "ticket_cuid_123456";

      const encoded = encodeCursor(createdAt, id);
      assert.ok(typeof encoded === "string" && encoded.length > 0);

      const decoded = decodeCursor(encoded);
      assert.equal(decoded.createdAt, createdAt.toISOString());
      assert.equal(decoded.id, id);
    });

    it("throws VALIDATION_ERROR on malformed base64 cursor", () => {
      assert.throws(
        () => decodeCursor("invalid-not-base64-json!"),
        (err: unknown) => err instanceof GraphQLError && err.extensions?.code === ErrorCode.VALIDATION_ERROR
      );
    });

    it("throws VALIDATION_ERROR on valid JSON without expected cursor properties", () => {
      const badPayload = Buffer.from(JSON.stringify({ wrongField: 123 }), "utf8").toString("base64url");
      assert.throws(
        () => decodeCursor(badPayload),
        (err: unknown) => err instanceof GraphQLError && err.extensions?.code === ErrorCode.VALIDATION_ERROR
      );
    });
  });
});
