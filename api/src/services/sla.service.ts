import { TicketPriority, TicketStatus } from "@prisma/client";

export type SlaStatus = "ON_TRACK" | "AT_RISK" | "BREACHED" | "MET";

export interface SlaTicketData {
  createdAt: Date;
  dueAt: Date;
  priority: TicketPriority;
  status: TicketStatus;
  firstRespondedAt: Date | null;
  resolvedAt?: Date | null;
}

export interface BusinessHoursConfig {
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
  timeZone: string;
  businessDays: readonly number[]; // 0=Sun, 1=Mon, ..., 6=Sat
  holidays?: ReadonlySet<string>; // Set of "YYYY-MM-DD" in configured timezone
}

export const DEFAULT_BUSINESS_HOURS_CONFIG: BusinessHoursConfig = {
  startHour: 9,
  startMinute: 0,
  endHour: 17,
  endMinute: 0,
  timeZone: process.env.BUSINESS_HOURS_TIMEZONE ?? "Asia/Kolkata",
  businessDays: [1, 2, 3, 4, 5], // Monday - Friday
};

export const DEFAULT_PRIORITY_SLA_HOURS: Readonly<Record<TicketPriority, number>> = {
  [TicketPriority.URGENT]: 4,
  [TicketPriority.HIGH]: 8,
  [TicketPriority.MEDIUM]: 16,
  [TicketPriority.LOW]: 24,
};

export interface ZonedDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dayOfWeek: number; // 0=Sun, 1=Mon, ..., 6=Sat
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  millisecond: number;
}

export function getZonedParts(date: Date, timeZone: string): ZonedDateParts {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;

  for (const part of parts) {
    switch (part.type) {
      case "year":
        year = Number.parseInt(part.value, 10);
        break;
      case "month":
        month = Number.parseInt(part.value, 10);
        break;
      case "day":
        day = Number.parseInt(part.value, 10);
        break;
      case "hour":
        hour = Number.parseInt(part.value, 10);
        break;
      case "minute":
        minute = Number.parseInt(part.value, 10);
        break;
      case "second":
        second = Number.parseInt(part.value, 10);
        break;
    }
  }

  const dayOfWeek = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const millisecond = date.getUTCMilliseconds();

  return { year, month, day, dayOfWeek, hour, minute, second, millisecond };
}

export function zonedToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  millisecond: number,
  timeZone: string
): Date {
  const candidateUtc = new Date(Date.UTC(year, month - 1, day, hour, minute, second, millisecond));
  const candidateParts = getZonedParts(candidateUtc, timeZone);
  const candidateZonedUtc = Date.UTC(
    candidateParts.year,
    candidateParts.month - 1,
    candidateParts.day,
    candidateParts.hour,
    candidateParts.minute,
    candidateParts.second,
    candidateParts.millisecond
  );

  const offset = candidateZonedUtc - candidateUtc.getTime();
  let result = new Date(candidateUtc.getTime() - offset);

  const checkParts = getZonedParts(result, timeZone);
  const checkZonedUtc = Date.UTC(
    checkParts.year,
    checkParts.month - 1,
    checkParts.day,
    checkParts.hour,
    checkParts.minute,
    checkParts.second,
    checkParts.millisecond
  );
  const diff = checkZonedUtc - candidateUtc.getTime();
  if (diff !== 0) {
    result = new Date(result.getTime() - diff);
  }

  return result;
}

export function isBusinessDay(parts: ZonedDateParts, config: BusinessHoursConfig): boolean {
  if (!config.businessDays.includes(parts.dayOfWeek)) {
    return false;
  }
  if (config.holidays && config.holidays.size > 0) {
    const isoDate = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
    if (config.holidays.has(isoDate)) {
      return false;
    }
  }
  return true;
}

export function rollForwardToBusinessHours(date: Date, config: BusinessHoursConfig): Date {
  let parts = getZonedParts(date, config.timeZone);

  while (!isBusinessDay(parts, config)) {
    const nextDayDate = new Date(date.getTime() + 24 * 60 * 60 * 1000);
    const nextDayParts = getZonedParts(nextDayDate, config.timeZone);
    date = zonedToUtc(
      nextDayParts.year,
      nextDayParts.month,
      nextDayParts.day,
      config.startHour,
      config.startMinute,
      0,
      0,
      config.timeZone
    );
    parts = getZonedParts(date, config.timeZone);
  }

  const currentMinutes = parts.hour * 60 + parts.minute;
  const startMinutes = config.startHour * 60 + config.startMinute;
  const endMinutes = config.endHour * 60 + config.endMinute;

  if (currentMinutes < startMinutes) {
    return zonedToUtc(
      parts.year,
      parts.month,
      parts.day,
      config.startHour,
      config.startMinute,
      0,
      0,
      config.timeZone
    );
  }

  if (currentMinutes >= endMinutes) {
    let nextDate = new Date(date.getTime() + 24 * 60 * 60 * 1000);
    let nextParts = getZonedParts(nextDate, config.timeZone);
    while (!isBusinessDay(nextParts, config)) {
      nextDate = new Date(nextDate.getTime() + 24 * 60 * 60 * 1000);
      nextParts = getZonedParts(nextDate, config.timeZone);
    }
    return zonedToUtc(
      nextParts.year,
      nextParts.month,
      nextParts.day,
      config.startHour,
      config.startMinute,
      0,
      0,
      config.timeZone
    );
  }

  return date;
}

export function addBusinessMinutes(date: Date, minutesToAdd: number, config: BusinessHoursConfig): Date {
  if (minutesToAdd <= 0) return date;

  let current = rollForwardToBusinessHours(date, config);
  let remainingMs = Math.round(minutesToAdd * 60 * 1000);

  while (remainingMs > 0) {
    const parts = getZonedParts(current, config.timeZone);
    const endOfToday = zonedToUtc(
      parts.year,
      parts.month,
      parts.day,
      config.endHour,
      config.endMinute,
      0,
      0,
      config.timeZone
    );

    const msUntilEnd = endOfToday.getTime() - current.getTime();

    if (remainingMs <= msUntilEnd) {
      return new Date(current.getTime() + remainingMs);
    }

    remainingMs -= msUntilEnd;

    let nextDate = new Date(endOfToday.getTime() + 12 * 60 * 60 * 1000);
    let nextParts = getZonedParts(nextDate, config.timeZone);
    while (!isBusinessDay(nextParts, config)) {
      nextDate = new Date(nextDate.getTime() + 24 * 60 * 60 * 1000);
      nextParts = getZonedParts(nextDate, config.timeZone);
    }
    current = zonedToUtc(
      nextParts.year,
      nextParts.month,
      nextParts.day,
      config.startHour,
      config.startMinute,
      0,
      0,
      config.timeZone
    );
  }

  return current;
}

export function calculateBusinessMinutesBetween(
  from: Date,
  to: Date,
  config: BusinessHoursConfig
): number {
  if (from.getTime() >= to.getTime()) {
    return 0;
  }

  let current = rollForwardToBusinessHours(from, config);
  if (current.getTime() >= to.getTime()) {
    return 0;
  }

  let totalBusinessMs = 0;

  while (current.getTime() < to.getTime()) {
    const parts = getZonedParts(current, config.timeZone);
    const endOfToday = zonedToUtc(
      parts.year,
      parts.month,
      parts.day,
      config.endHour,
      config.endMinute,
      0,
      0,
      config.timeZone
    );

    if (to.getTime() <= endOfToday.getTime()) {
      const ms = to.getTime() - current.getTime();
      totalBusinessMs += ms;
      break;
    }

    const msUntilEnd = endOfToday.getTime() - current.getTime();
    totalBusinessMs += msUntilEnd;

    let nextDate = new Date(endOfToday.getTime() + 12 * 60 * 60 * 1000);
    let nextParts = getZonedParts(nextDate, config.timeZone);
    while (!isBusinessDay(nextParts, config)) {
      nextDate = new Date(nextDate.getTime() + 24 * 60 * 60 * 1000);
      nextParts = getZonedParts(nextDate, config.timeZone);
    }
    current = zonedToUtc(
      nextParts.year,
      nextParts.month,
      nextParts.day,
      config.startHour,
      config.startMinute,
      0,
      0,
      config.timeZone
    );
  }

  return totalBusinessMs / (60 * 1000);
}

export interface SlaService {
  calculateDueAt(startTime: Date, priority: TicketPriority): Date;
  calculateSlaDeadline(startTime: Date, priority: TicketPriority): Date;
  computeSlaStatus(ticket: SlaTicketData, now?: Date): SlaStatus;
  getSlaDurationMinutes(priority: TicketPriority): number;
}

export class DedicatedSlaService implements SlaService {
  private readonly config: BusinessHoursConfig;
  private readonly priorityHours: Readonly<Record<TicketPriority, number>>;

  constructor(
    config: BusinessHoursConfig = DEFAULT_BUSINESS_HOURS_CONFIG,
    priorityHours: Readonly<Record<TicketPriority, number>> = DEFAULT_PRIORITY_SLA_HOURS
  ) {
    this.config = config;
    this.priorityHours = priorityHours;
  }

  getSlaDurationMinutes(priority: TicketPriority): number {
    const hours = this.priorityHours[priority];
    return hours * 60;
  }

  calculateDueAt(startTime: Date, priority: TicketPriority): Date {
    return this.calculateSlaDeadline(startTime, priority);
  }

  calculateSlaDeadline(startTime: Date, priority: TicketPriority): Date {
    const durationMinutes = this.getSlaDurationMinutes(priority);
    return addBusinessMinutes(startTime, durationMinutes, this.config);
  }

  computeSlaStatus(ticket: SlaTicketData, now = new Date()): SlaStatus {
    const dueTime = ticket.dueAt.getTime();

    // 1. If first staff response exists
    if (ticket.firstRespondedAt !== null) {
      const responseTime = ticket.firstRespondedAt.getTime();
      return responseTime <= dueTime ? "MET" : "BREACHED";
    }

    // 2. If no staff response exists and deadline has been reached or passed
    const nowTime = now.getTime();
    if (nowTime >= dueTime) {
      return "BREACHED";
    }

    // 3. No first response exists and now is strictly before deadline
    const totalSlaMinutes = this.getSlaDurationMinutes(ticket.priority);
    const remainingBusinessMinutes = calculateBusinessMinutesBetween(now, ticket.dueAt, this.config);

    if (totalSlaMinutes <= 0) {
      return "BREACHED";
    }

    const remainingRatio = remainingBusinessMinutes / totalSlaMinutes;

    // ON_TRACK if remaining business time >= 20% of original SLA duration
    if (remainingRatio >= 0.2) {
      return "ON_TRACK";
    }

    // AT_RISK if remaining business time < 20% of original SLA duration, but deadline not reached
    return "AT_RISK";
  }
}

export const slaService: SlaService = new DedicatedSlaService();
