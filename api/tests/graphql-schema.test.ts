import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createSchema } from "graphql-yoga";
import { graphql } from "graphql";
import { PrismaClient, Role } from "@prisma/client";
import { resolvers } from "../src/resolvers/index.js";
import type { GraphQLContext } from "../src/context.js";
import type { SafeUser } from "../src/auth.js";

describe("GraphQL Schema & Resolvers Boundary", () => {
  const schemaDir = fileURLToPath(new URL("../schema", import.meta.url));

  async function getTestSchema() {
    const schemaFiles = (await readdir(schemaDir))
      .filter((file) => file.endsWith(".graphql"))
      .sort();

    const typeDefs = await Promise.all(
      schemaFiles.map((file) => readFile(join(schemaDir, file), "utf8"))
    );

    return createSchema<GraphQLContext>({
      typeDefs,
      resolvers,
    });
  }

  it("successfully loads and parses all .graphql schema files with resolvers", async () => {
    const schema = await getTestSchema();
    assert.ok(schema);
    const queryType = schema.getQueryType();
    assert.ok(queryType);
    assert.ok(queryType.getFields().me);
    assert.ok(queryType.getFields().users);
    assert.ok(queryType.getFields().tickets);
    assert.ok(queryType.getFields().ticket);

    const mutationType = schema.getMutationType();
    assert.ok(mutationType);
    assert.ok(mutationType.getFields().register);
    assert.ok(mutationType.getFields().login);
    assert.ok(mutationType.getFields().logout);
    assert.ok(mutationType.getFields().createTicket);
    assert.ok(mutationType.getFields().updateTicket);
    assert.ok(mutationType.getFields().assignTicket);
    assert.ok(mutationType.getFields().changeTicketStatus);
    assert.ok(mutationType.getFields().addComment);
  });

  it("returns current user on me query when authenticated", async () => {
    const schema = await getTestSchema();
    const mockUser: SafeUser = {
      id: "user-123",
      email: "test@example.com",
      name: "Test User",
      role: Role.CUSTOMER,
      createdAt: new Date("2026-08-24T10:00:00.000Z"),
    };

    const contextValue: GraphQLContext = {
      user: mockUser,
      prisma: {} as unknown as PrismaClient,
    };

    const result = await graphql({
      schema,
      source: `
        query {
          me {
            id
            email
            name
            role
            createdAt
          }
        }
      `,
      contextValue,
    });

    assert.equal(result.errors, undefined);
    assert.deepEqual(JSON.parse(JSON.stringify(result.data)), {
      me: {
        id: "user-123",
        email: "test@example.com",
        name: "Test User",
        role: "CUSTOMER",
        createdAt: "2026-08-24T10:00:00.000Z",
      },
    });
  });

  it("returns UNAUTHENTICATED when querying me while unauthenticated", async () => {
    const schema = await getTestSchema();
    const contextValue: GraphQLContext = {
      user: null,
      prisma: {} as unknown as PrismaClient,
    };

    const result = await graphql({
      schema,
      source: `
        query {
          me {
            id
          }
        }
      `,
      contextValue,
    });

    assert.ok(result.errors && result.errors.length > 0);
    assert.equal(result.errors[0].extensions.code, "UNAUTHENTICATED");
  });

  it("returns UNAUTHENTICATED error code when creating ticket while unauthenticated", async () => {
    const schema = await getTestSchema();
    const contextValue: GraphQLContext = {
      user: null,
      prisma: {} as unknown as PrismaClient,
    };

    const result = await graphql({
      schema,
      source: `
        mutation {
          createTicket(input: { title: "Test Ticket", description: "Test Description" }) {
            id
          }
        }
      `,
      contextValue,
    });

    assert.ok(result.errors && result.errors.length > 0);
    assert.equal(result.errors[0].extensions?.code, "UNAUTHENTICATED");
  });
});
