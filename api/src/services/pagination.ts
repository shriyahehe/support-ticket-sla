import { validationError } from "../errors.js";

export interface CursorPayload {
  createdAt: string;
  id: string;
}

export function encodeCursor(createdAt: Date, id: string): string {
  const payload: CursorPayload = {
    createdAt: createdAt.toISOString(),
    id,
  };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string): CursorPayload {
  try {
    const raw = Buffer.from(cursor, "base64url").toString("utf8");
    const parsed = JSON.parse(raw) as { createdAt?: unknown; id?: unknown };
    if (typeof parsed.createdAt !== "string" || typeof parsed.id !== "string") {
      throw new Error("Invalid cursor structure.");
    }
    const parsedDate = new Date(parsed.createdAt);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new Error("Invalid cursor date.");
    }
    return { createdAt: parsed.createdAt, id: parsed.id };
  } catch {
    throw validationError("Invalid pagination cursor provided.");
  }
}
