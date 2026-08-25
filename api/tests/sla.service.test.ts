import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TicketPriority, TicketStatus } from "@prisma/client";
import {
  DedicatedSlaService,
  DEFAULT_BUSINESS_HOURS_CONFIG,
  DEFAULT_PRIORITY_SLA_HOURS,
  getZonedParts,
  rollForwardToBusinessHours,
  zonedToUtc,
  type BusinessHoursConfig,
  type SlaTicketData,
} from "../src/services/sla.service.js";

describe("SLA Business Hours Engine & Status Calculation", () => {
  const config: BusinessHoursConfig = {
    startHour: 9,
    startMinute: 0,
    endHour: 17,
    endMinute: 0,
    timeZone: "Asia/Kolkata",
    businessDays: [1, 2, 3, 4, 5],
  };

  const slaService = new DedicatedSlaService(config, DEFAULT_PRIORITY_SLA_HOURS);

  // Helper to create a UTC Date representing a specific time in Asia/Kolkata
  function kolkataDate(
    year: number,
    month: number,
    day: number,
    hour: number,
    minute: number,
    second = 0,
    ms = 0
  ): Date {
    return zonedToUtc(year, month, day, hour, minute, second, ms, config.timeZone);
  }

  describe("Deadline Calculation", () => {
    it("calculates deadline for ticket created during business hours on Monday (URGENT: 4h)", () => {
      // Monday 2026-08-24 10:00 IST
      const createdAt = kolkataDate(2026, 8, 24, 10, 0);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.URGENT);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.year, 2026);
      assert.equal(parts.month, 8);
      assert.equal(parts.day, 24); // Monday
      assert.equal(parts.hour, 14);
      assert.equal(parts.minute, 0);
    });

    it("preserves exact seconds and milliseconds without loss during business duration calculation", () => {
      // Monday 2026-08-24 10:15:32.456 IST + 4h URGENT -> Monday 14:15:32.456 IST
      const createdAt = kolkataDate(2026, 8, 24, 10, 15, 32, 456);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.URGENT);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.year, 2026);
      assert.equal(parts.month, 8);
      assert.equal(parts.day, 24);
      assert.equal(parts.hour, 14);
      assert.equal(parts.minute, 15);
      assert.equal(parts.second, 32);
      assert.equal(parts.millisecond, 456);
      assert.equal(dueAt.getTime() - createdAt.getTime(), 4 * 60 * 60 * 1000);
    });

    it("calculates deadline for ticket created before business hours (rolls forward to 09:00)", () => {
      // Monday 2026-08-24 06:30 IST -> rolls to Monday 09:00 IST + 4h -> Monday 13:00 IST
      const createdAt = kolkataDate(2026, 8, 24, 6, 30);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.URGENT);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.year, 2026);
      assert.equal(parts.month, 8);
      assert.equal(parts.day, 24);
      assert.equal(parts.hour, 13);
      assert.equal(parts.minute, 0);
    });

    it("calculates deadline for ticket created after business hours (rolls forward to next business day 09:00)", () => {
      // Monday 2026-08-24 19:45 IST -> rolls to Tuesday 2026-08-25 09:00 IST + 4h -> Tuesday 13:00 IST
      const createdAt = kolkataDate(2026, 8, 24, 19, 45);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.URGENT);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.year, 2026);
      assert.equal(parts.month, 8);
      assert.equal(parts.day, 25); // Tuesday
      assert.equal(parts.hour, 13);
      assert.equal(parts.minute, 0);
    });

    it("calculates multi-day SLA across days (HIGH: 8h spanning Thursday to Friday)", () => {
      // Thursday 2026-08-27 15:00 IST (2 hours on Thu: 15:00-17:00, remaining 6 hours on Fri: 09:00-15:00)
      const createdAt = kolkataDate(2026, 8, 27, 15, 0);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.HIGH);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.year, 2026);
      assert.equal(parts.month, 8);
      assert.equal(parts.day, 28); // Friday
      assert.equal(parts.hour, 15);
      assert.equal(parts.minute, 0);
    });

    it("correctly rolls over weekend from Friday to Monday (URGENT: 4h created Friday afternoon)", () => {
      // Friday 2026-08-28 15:00 IST (2 hours Fri 15:00-17:00, Sat & Sun skipped, 2 hours Mon 09:00-11:00)
      const createdAt = kolkataDate(2026, 8, 28, 15, 0);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.URGENT);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.year, 2026);
      assert.equal(parts.month, 8);
      assert.equal(parts.day, 31); // Monday
      assert.equal(parts.hour, 11);
      assert.equal(parts.minute, 0);
    });

    it("correctly rolls weekend creation on Sunday to Monday", () => {
      // Sunday 2026-08-30 14:00 IST -> rolls to Monday 09:00 IST + 8h (HIGH) -> Monday 17:00 IST
      const createdAt = kolkataDate(2026, 8, 30, 14, 0);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.HIGH);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.year, 2026);
      assert.equal(parts.month, 8);
      assert.equal(parts.day, 31); // Monday
      assert.equal(parts.hour, 17);
      assert.equal(parts.minute, 0);
    });

    it("handles creation exactly at opening boundary (09:00:00)", () => {
      // Monday 2026-08-24 09:00:00 IST + 4h -> Monday 13:00:00 IST
      const createdAt = kolkataDate(2026, 8, 24, 9, 0, 0, 0);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.URGENT);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.day, 24);
      assert.equal(parts.hour, 13);
      assert.equal(parts.minute, 0);
    });

    it("handles creation exactly at closing boundary (17:00:00, rolls to next day opening)", () => {
      // Monday 2026-08-24 17:00:00 IST -> rolls to Tuesday 09:00 IST + 4h -> Tuesday 13:00 IST
      const createdAt = kolkataDate(2026, 8, 24, 17, 0, 0, 0);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.URGENT);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.day, 25); // Tuesday
      assert.equal(parts.hour, 13);
      assert.equal(parts.minute, 0);
    });

    it("handles deadline landing exactly at closing boundary (Monday 09:00 + 8h HIGH -> Monday 17:00)", () => {
      const createdAt = kolkataDate(2026, 8, 24, 9, 0);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.HIGH);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.day, 24);
      assert.equal(parts.hour, 17);
      assert.equal(parts.minute, 0);
    });

    it("handles 3-day SLA (LOW: 24h) spanning Monday to Thursday", () => {
      // Monday 2026-08-24 10:00 IST + 24h -> Thursday 2026-08-27 10:00 IST
      const createdAt = kolkataDate(2026, 8, 24, 10, 0);
      const dueAt = slaService.calculateSlaDeadline(createdAt, TicketPriority.LOW);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.day, 27); // Thursday
      assert.equal(parts.hour, 10);
      assert.equal(parts.minute, 0);
    });
  });

  describe("SLA Status Computation", () => {
    const monday10am = kolkataDate(2026, 8, 24, 10, 0);
    const monday2pmDue = kolkataDate(2026, 8, 24, 14, 0); // 4h = 240 min SLA

    it("returns ON_TRACK when no response exists and >= 20% time remains", () => {
      // At 11:00 IST, remaining is 3 hours (180 min) out of 240 min = 75% >= 20%
      const ticket: SlaTicketData = {
        createdAt: monday10am,
        dueAt: monday2pmDue,
        priority: TicketPriority.URGENT,
        status: TicketStatus.OPEN,
        firstRespondedAt: null,
      };

      const now = kolkataDate(2026, 8, 24, 11, 0);
      assert.equal(slaService.computeSlaStatus(ticket, now), "ON_TRACK");
    });

    it("returns AT_RISK when no response exists and < 20% time remains before deadline", () => {
      // 20% of 240 min is 48 min.
      // At 13:30 IST, remaining is 30 min out of 240 min = 12.5% < 20%
      const ticket: SlaTicketData = {
        createdAt: monday10am,
        dueAt: monday2pmDue,
        priority: TicketPriority.URGENT,
        status: TicketStatus.OPEN,
        firstRespondedAt: null,
      };

      const now = kolkataDate(2026, 8, 24, 13, 30);
      assert.equal(slaService.computeSlaStatus(ticket, now), "AT_RISK");
    });

    it("returns BREACHED when no response exists and now is exactly equal to dueAt", () => {
      // At exactly 14:00:00.000 IST (dueAt instant) with no staff response
      const ticket: SlaTicketData = {
        createdAt: monday10am,
        dueAt: monday2pmDue,
        priority: TicketPriority.URGENT,
        status: TicketStatus.OPEN,
        firstRespondedAt: null,
      };

      const now = monday2pmDue;
      assert.equal(slaService.computeSlaStatus(ticket, now), "BREACHED");
    });

    it("returns BREACHED when no response exists and deadline has passed", () => {
      // At 14:01 IST, deadline was 14:00
      const ticket: SlaTicketData = {
        createdAt: monday10am,
        dueAt: monday2pmDue,
        priority: TicketPriority.URGENT,
        status: TicketStatus.OPEN,
        firstRespondedAt: null,
      };

      const now = kolkataDate(2026, 8, 24, 14, 1);
      assert.equal(slaService.computeSlaStatus(ticket, now), "BREACHED");
    });

    it("returns MET when first staff response occurred before the deadline", () => {
      const ticket: SlaTicketData = {
        createdAt: monday10am,
        dueAt: monday2pmDue,
        priority: TicketPriority.URGENT,
        status: TicketStatus.OPEN,
        firstRespondedAt: kolkataDate(2026, 8, 24, 12, 15),
      };

      // Even if current time is days later, SLA is MET because response was recorded on time
      const now = kolkataDate(2026, 8, 26, 16, 0);
      assert.equal(slaService.computeSlaStatus(ticket, now), "MET");
    });

    it("returns MET when first staff response occurred exactly at the deadline", () => {
      const ticket: SlaTicketData = {
        createdAt: monday10am,
        dueAt: monday2pmDue,
        priority: TicketPriority.URGENT,
        status: TicketStatus.OPEN,
        firstRespondedAt: kolkataDate(2026, 8, 24, 14, 0, 0, 0),
      };

      const now = kolkataDate(2026, 8, 25, 9, 0);
      assert.equal(slaService.computeSlaStatus(ticket, now), "MET");
    });

    it("returns BREACHED when first staff response occurred after the deadline", () => {
      const ticket: SlaTicketData = {
        createdAt: monday10am,
        dueAt: monday2pmDue,
        priority: TicketPriority.URGENT,
        status: TicketStatus.OPEN,
        firstRespondedAt: kolkataDate(2026, 8, 24, 14, 15), // 15 min late
      };

      const now = kolkataDate(2026, 8, 25, 10, 0);
      assert.equal(slaService.computeSlaStatus(ticket, now), "BREACHED");
    });

    it("does not mark a resolved ticket MET if it never received a staff response and deadline passed", () => {
      const ticket: SlaTicketData = {
        createdAt: monday10am,
        dueAt: monday2pmDue,
        priority: TicketPriority.URGENT,
        status: TicketStatus.RESOLVED,
        firstRespondedAt: null,
        resolvedAt: kolkataDate(2026, 8, 24, 15, 0),
      };

      const now = kolkataDate(2026, 8, 24, 15, 30);
      assert.equal(slaService.computeSlaStatus(ticket, now), "BREACHED");
    });
  });

  describe("Holiday Extension Support", () => {
    it("supports configurable holiday exclusion without code modification", () => {
      const holidayConfig: BusinessHoursConfig = {
        ...config,
        holidays: new Set(["2026-08-25"]), // Tuesday is a holiday
      };
      const holidaySla = new DedicatedSlaService(holidayConfig, DEFAULT_PRIORITY_SLA_HOURS);

      // Monday 2026-08-24 15:00 + HIGH (8h)
      // Mon 15:00-17:00 (2h). Tue is holiday. Wed 09:00-15:00 (6h) -> Wednesday 15:00
      const createdAt = kolkataDate(2026, 8, 24, 15, 0);
      const dueAt = holidaySla.calculateSlaDeadline(createdAt, TicketPriority.HIGH);

      const parts = getZonedParts(dueAt, config.timeZone);
      assert.equal(parts.day, 26); // Wednesday
      assert.equal(parts.hour, 15);
      assert.equal(parts.minute, 0);
    });
  });

  describe("DST & Dynamic Timezone Support", () => {
    it("dynamically handles timezones with Daylight Saving Time (e.g. America/New_York)", () => {
      const nyConfig: BusinessHoursConfig = {
        startHour: 9,
        startMinute: 0,
        endHour: 17,
        endMinute: 0,
        timeZone: "America/New_York",
        businessDays: [1, 2, 3, 4, 5],
      };
      const nySla = new DedicatedSlaService(nyConfig, DEFAULT_PRIORITY_SLA_HOURS);

      // In summer EDT (UTC-4): Monday 2026-07-13 10:00 EDT (14:00 UTC)
      const nyDateSummer = zonedToUtc(2026, 7, 13, 10, 0, 0, 0, "America/New_York");
      const dueAtSummer = nySla.calculateSlaDeadline(nyDateSummer, TicketPriority.URGENT);
      const partsSummer = getZonedParts(dueAtSummer, "America/New_York");
      assert.equal(partsSummer.hour, 14); // 14:00 EDT (18:00 UTC)
      assert.equal(dueAtSummer.toISOString(), "2026-07-13T18:00:00.000Z");

      // In winter EST (UTC-5): Monday 2026-12-14 10:00 EST (15:00 UTC)
      const nyDateWinter = zonedToUtc(2026, 12, 14, 10, 0, 0, 0, "America/New_York");
      const dueAtWinter = nySla.calculateSlaDeadline(nyDateWinter, TicketPriority.URGENT);
      const partsWinter = getZonedParts(dueAtWinter, "America/New_York");
      assert.equal(partsWinter.hour, 14); // 14:00 EST (19:00 UTC)
      assert.equal(dueAtWinter.toISOString(), "2026-12-14T19:00:00.000Z");
    });
  });
});
