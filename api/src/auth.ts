import "dotenv/config";
import { PrismaClient, type User } from "@prisma/client";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

export const prisma = new PrismaClient();
const secret = new TextEncoder().encode(process.env.JWT_SECRET ?? "");
const cookieName = "support_session";

const credentialsSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(12).max(128),
});
export const registerSchema = credentialsSchema.extend({ name: z.string().trim().min(1).max(100) });

export type SafeUser = Pick<User, "id" | "email" | "name" | "role" | "createdAt">;

function requireSecret(): void {
  if (secret.length < 32) throw new Error("JWT_SECRET must contain at least 32 bytes.");
}

export async function createUser(input: unknown): Promise<SafeUser> {
  const value = registerSchema.parse(input);
  const passwordHash = await bcrypt.hash(value.password, 12);
  try {
    return await prisma.user.create({
      data: { name: value.name, email: value.email, passwordHash },
      select: { id: true, email: true, name: true, role: true, createdAt: true },
    });
  } catch (error: unknown) {
    if (isPrismaUniqueError(error)) throw new Error("An account with that email already exists.");
    throw error;
  }
}

export async function authenticate(input: unknown): Promise<SafeUser> {
  const value = credentialsSchema.parse(input);
  const user = await prisma.user.findUnique({ where: { email: value.email } });
  if (!user || !(await bcrypt.compare(value.password, user.passwordHash))) throw new Error("Invalid email or password.");
  return { id: user.id, email: user.email, name: user.name, role: user.role, createdAt: user.createdAt };
}

export async function signSession(userId: string): Promise<string> {
  requireSecret();
  return new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(userId).setIssuedAt().setExpirationTime("8h").sign(secret);
}

export async function sessionUser(token: string | undefined): Promise<SafeUser | null> {
  if (!token || secret.length < 32) return null;
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
    if (!payload.sub) return null;
    return prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, email: true, name: true, role: true, createdAt: true } });
  } catch { return null; }
}

export function sessionCookie(token: string, clear = false): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  const lifetime = clear ? "; Max-Age=0" : "; Max-Age=28800";
  return `${cookieName}=${clear ? "" : token}; HttpOnly; SameSite=Lax; Path=/${secure}${lifetime}`;
}

export function readSessionCookie(header: string | undefined): string | undefined {
  return header?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
}

function isPrismaUniqueError(error: unknown): error is { code: string } {
  return typeof error === "object" && error !== null && "code" in error && (error as { code: unknown }).code === "P2002";
}
