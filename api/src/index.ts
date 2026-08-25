import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createSchema, createYoga } from "graphql-yoga";
import { ZodError } from "zod";
import {
  authenticate,
  createUser,
  prisma,
  readSessionCookie,
  sessionCookie,
  sessionUser,
  signSession,
} from "./auth.js";
import type { GraphQLContext } from "./context.js";
import { resolvers } from "./resolvers/index.js";

const schemaDir = fileURLToPath(new URL("../schema", import.meta.url));
const schemaFiles = (await readdir(schemaDir))
  .filter((file) => file.endsWith(".graphql"))
  .sort();

const typeDefs = await Promise.all(
  schemaFiles.map((file) => readFile(join(schemaDir, file), "utf8"))
);

const schema = createSchema<GraphQLContext>({
  typeDefs,
  resolvers,
});

const yoga = createYoga<GraphQLContext>({
  schema,
  graphqlEndpoint: "/graphql",
  context: async ({ request }): Promise<GraphQLContext> => {
    const cookieHeader = request.headers.get("cookie") ?? undefined;
    const user = await sessionUser(readSessionCookie(cookieHeader));
    return {
      user,
      prisma,
    };
  },
});

async function readJson(request: IncomingMessage): Promise<unknown> {
  let body = "";
  for await (const chunk of request) body += String(chunk);
  return JSON.parse(body) as unknown;
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

async function handleAuth(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
  if (!request.url?.startsWith("/auth/")) return false;
  if (request.method === "POST" && request.url === "/auth/register") {
    const user = await createUser(await readJson(request));
    response.setHeader("Set-Cookie", sessionCookie(await signSession(user.id)));
    sendJson(response, 201, { user });
    return true;
  }
  if (request.method === "POST" && request.url === "/auth/login") {
    const user = await authenticate(await readJson(request));
    response.setHeader("Set-Cookie", sessionCookie(await signSession(user.id)));
    sendJson(response, 200, { user });
    return true;
  }
  if (request.method === "POST" && request.url === "/auth/logout") {
    response.setHeader("Set-Cookie", sessionCookie("", true));
    sendJson(response, 200, { ok: true });
    return true;
  }
  sendJson(response, 404, { error: "Not found" });
  return true;
}

const server = createServer(async (request, response) => {
  try {
    if (await handleAuth(request, response)) return;
    await yoga(request, response);
  } catch (error: unknown) {
    const message =
      error instanceof ZodError
        ? "Invalid request input."
        : error instanceof Error
        ? error.message
        : "Unexpected error.";
    sendJson(response, 400, { error: message });
  }
});

const PORT = Number(process.env.PORT ?? 4000);
server.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}/graphql`);
});
