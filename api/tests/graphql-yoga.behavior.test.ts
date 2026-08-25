import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { createSchema, createYoga } from "graphql-yoga";
import {
  PrismaClient,
  Role,
  TicketPriority,
  TicketStatus,
  type Comment,
  type Ticket,
  type TicketEvent,
  type User,
} from "@prisma/client";

import { prisma as authPrisma } from "../src/auth.js";
import type { GraphQLContext } from "../src/context.js";
import { resolvers } from "../src/resolvers/index.js";

type GraphqlError = {
  extensions?: {
    code?: string;
  };
};

type GraphqlResult = {
  data?: Record<string, unknown> | null;
  errors?: GraphqlError[];
};

const instant = new Date("2026-08-24T10:00:00.000Z");
const future = new Date("2099-08-24T14:00:00.000Z");

function makeUser(
  id: string,
  role: Role,
  email = `${id}@example.test`,
): User {
  return {
    id,
    role,
    email,
    name: id,
    passwordHash: `hash-${id}`,
    createdAt: instant,
  };
}

function makeTicket(
  id: string,
  creatorId: string,
  assigneeId: string | null = null,
  overrides: Partial<Ticket> = {},
): Ticket {
  return {
    id,
    title: `Title ${id}`,
    description: `Description ${id}`,
    priority: TicketPriority.MEDIUM,
    status: TicketStatus.OPEN,
    createdAt: instant,
    updatedAt: instant,
    dueAt: future,
    firstRespondedAt: null,
    resolvedAt: null,
    creatorId,
    assigneeId,
    ...overrides,
  };
}

type TicketWhere = {
  creatorId?: string;
  assigneeId?: string;
  status?: TicketStatus | { in: TicketStatus[] };
  priority?: TicketPriority;
  OR?: unknown[];
  AND?: unknown[];
};

function whereMatches(ticket: Ticket, where: unknown): boolean {
  if (!where || typeof where !== "object") {
    return true;
  }

  const value = where as TicketWhere;

  if (value.creatorId && ticket.creatorId !== value.creatorId) {
    return false;
  }

  if (value.assigneeId && ticket.assigneeId !== value.assigneeId) {
    return false;
  }

  if (value.priority && ticket.priority !== value.priority) {
    return false;
  }

  if (value.status) {
    const statuses =
      typeof value.status === "string"
        ? [value.status]
        : value.status.in;

    if (!statuses.includes(ticket.status)) {
      return false;
    }
  }

  if (value.OR) {
    const searchable = value.OR.some((part) => {
      const entry = part as {
        title?: {
          contains?: string;
        };
        description?: {
          contains?: string;
        };
      };

      const titleMatches =
        entry.title?.contains !== undefined &&
        ticket.title
          .toLowerCase()
          .includes(entry.title.contains.toLowerCase());

      const descriptionMatches =
        entry.description?.contains !== undefined &&
        ticket.description
          .toLowerCase()
          .includes(entry.description.contains.toLowerCase());

      return titleMatches || descriptionMatches;
    });

    if (!searchable) {
      return false;
    }
  }

  if (value.AND) {
    return value.AND.every((part) => whereMatches(ticket, part));
  }

  return true;
}

function database() {
  const users: User[] = [
    makeUser("customer-1", Role.CUSTOMER),
    makeUser("customer-2", Role.CUSTOMER),
    makeUser("agent-1", Role.AGENT),
    makeUser("agent-2", Role.AGENT),
    makeUser("admin-1", Role.ADMIN),
  ];

  const tickets: Ticket[] = [
    makeTicket(
      "ticket-1",
      "customer-1",
      "agent-1",
      {
        title: "Printer outage",
        priority: TicketPriority.HIGH,
      },
    ),
    makeTicket(
      "ticket-2",
      "customer-2",
      "agent-2",
      {
        description: "VPN connection is failing",
      },
    ),
    makeTicket("ticket-3", "customer-2"),
  ];

  const comments: Comment[] = [];
  const events: TicketEvent[] = [];

  let sequence = 10;

  const client = {
    user: {
      findUnique: async (
        input: unknown,
      ): Promise<User | null> => {
        const where = (
          input as {
            where: {
              id?: string;
              email?: string;
            };
          }
        ).where;

        return (
          users.find(
            (entry) =>
              entry.id === where.id ||
              entry.email === where.email,
          ) ?? null
        );
      },

      create: async (
        input: unknown,
      ): Promise<User> => {
        const data = (
          input as {
            data: {
              name: string;
              email: string;
              passwordHash: string;
            };
          }
        ).data;

        if (
          users.some(
            (entry) => entry.email === data.email,
          )
        ) {
          throw {
            code: "P2002",
          };
        }

        const entry = makeUser(
          `user-${sequence++}`,
          Role.CUSTOMER,
          data.email,
        );

        entry.name = data.name;
        entry.passwordHash = data.passwordHash;

        users.push(entry);

        return entry;
      },

      findMany: async (): Promise<User[]> => users,
    },

    ticket: {
      findUnique: async (
        input: unknown,
      ): Promise<Ticket | null> => {
        const id = (
          input as {
            where: {
              id: string;
            };
          }
        ).where.id;

        return (
          tickets.find(
            (entry) => entry.id === id,
          ) ?? null
        );
      },

      create: async (
        input: unknown,
      ): Promise<Ticket> => {
        const data = (
          input as {
            data: {
              title: string;
              description: string;
              priority: TicketPriority;
              status: TicketStatus;
              createdAt: Date;
              dueAt: Date;
              creatorId: string;
            };
          }
        ).data;

        const entry: Ticket = {
          id: `ticket-${sequence++}`,
          title: data.title,
          description: data.description,
          priority: data.priority,
          status: data.status,
          createdAt: data.createdAt,
          updatedAt: data.createdAt,
          dueAt: data.dueAt,
          firstRespondedAt: null,
          resolvedAt: null,
          creatorId: data.creatorId,
          assigneeId: null,
        };

        tickets.push(entry);

        return entry;
      },

      update: async (
        input: unknown,
      ): Promise<Ticket> => {
        const value = input as {
          where: {
            id: string;
          };
          data: Partial<Ticket>;
        };

        const entry = tickets.find(
          (item) =>
            item.id === value.where.id,
        );

        if (!entry) {
          throw new Error("missing ticket");
        }

        Object.assign(
          entry,
          value.data,
          {
            updatedAt: instant,
          },
        );

        return entry;
      },

      findMany: async (
        input: unknown,
      ): Promise<Ticket[]> => {
        const value = input as {
          where?: unknown;
          take?: number;
          orderBy?: Array<{
            createdAt: "asc" | "desc";
          }>;
        };

        const matched = tickets.filter(
          (entry) =>
            whereMatches(
              entry,
              value.where,
            ),
        );

        const ordered =
          value.orderBy?.[0]?.createdAt ===
          "asc"
            ? matched
            : [...matched].reverse();

        return value.take === undefined
          ? ordered
          : ordered.slice(
              0,
              value.take,
            );
      },

      count: async (
        input: unknown,
      ): Promise<number> => {
        return tickets.filter(
          (entry) =>
            whereMatches(
              entry,
              (
                input as {
                  where?: unknown;
                }
              ).where,
            ),
        ).length;
      },
    },

    comment: {
      create: async (
        input: unknown,
      ): Promise<Comment> => {
        const data = (
          input as {
            data: {
              ticketId: string;
              authorId: string;
              body: string;
            };
          }
        ).data;

        const entry: Comment = {
          id: `comment-${sequence++}`,
          createdAt: instant,
          ...data,
        };

        comments.push(entry);

        return entry;
      },

      findMany: async (
        input: unknown,
      ): Promise<Comment[]> => {
        const ticketId = (
          input as {
            where: {
              ticketId: string;
            };
          }
        ).where.ticketId;

        return comments.filter(
          (entry) =>
            entry.ticketId === ticketId,
        );
      },
    },

    ticketEvent: {
      create: async (
        input: unknown,
      ): Promise<TicketEvent> => {
        const data = (
          input as {
            data: Omit<
              TicketEvent,
              "id" | "createdAt"
            >;
          }
        ).data;

        const entry: TicketEvent = {
          id: `event-${sequence++}`,
          createdAt: instant,
          ...data,
        };

        events.push(entry);

        return entry;
      },

      findMany: async (
        input: unknown,
      ): Promise<TicketEvent[]> => {
        const ticketId = (
          input as {
            where: {
              ticketId: string;
            };
          }
        ).where.ticketId;

        return events.filter(
          (entry) =>
            entry.ticketId === ticketId,
        );
      },
    },

    $transaction: async <T>(
      callback: (
        transaction: unknown,
      ) => Promise<T>,
    ): Promise<T> => {
      return callback(client);
    },
  };

  return {
    prisma:
      client as unknown as PrismaClient,
    users,
    tickets,
    comments,
    events,
    client,
  };
}

async function yogaFor(
  store: ReturnType<typeof database>,
) {
  const directory = fileURLToPath(
    new URL(
      "../schema",
      import.meta.url,
    ),
  );

  const files = await readdir(
    directory,
  );

  const typeDefs = await Promise.all(
    files
      .filter((file) =>
        file.endsWith(".graphql"),
      )
      .sort()
      .map((file) =>
        readFile(
          join(directory, file),
          "utf8",
        ),
      ),
  );

  const schema =
    createSchema<GraphQLContext>({
      typeDefs,
      resolvers,
    });

  return createYoga<GraphQLContext>({
    schema,
    graphqlEndpoint: "/graphql",

    context: ({
      request,
    }) => ({
      user:
        store.users.find(
          (entry) =>
            entry.id ===
            request.headers.get(
              "x-user",
            ),
        ) ?? null,

      prisma: store.prisma,
    }),
  });
}

async function execute(
  yoga: Awaited<
    ReturnType<typeof yogaFor>
  >,
  source: string,
  userId?: string,
  variables?: Record<
    string,
    unknown
  >,
): Promise<GraphqlResult> {
  const headers: Record<
    string,
    string
  > = {
    "content-type":
      "application/json",
  };

  if (userId) {
    headers["x-user"] = userId;
  }

  const response =
    await yoga.fetch(
      new Request(
        "http://test/graphql",
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            query: source,
            variables,
          }),
        },
      ),
    );

  return response.json() as Promise<GraphqlResult>;
}

function code(
  result: GraphqlResult,
): string | undefined {
  return result.errors?.[0]
    ?.extensions?.code;
}

describe(
  "GraphQL Yoga API behavior",
  () => {
    it(
      "enforces unauthenticated me and never exposes User secrets",
      async () => {
        const store =
          database();

        const yoga =
          await yogaFor(
            store,
          );

        const anonymous =
          await execute(
            yoga,
            `
              query {
                me {
                  id
                }
              }
            `,
          );

        assert.equal(
          code(anonymous),
          "UNAUTHENTICATED",
        );

        const invalidField =
          await execute(
            yoga,
            `
              query {
                me {
                  passwordHash
                }
              }
            `,
            "customer-1",
          );

        assert.ok(
          invalidField.errors &&
            invalidField.errors.length >
              0,
        );

        const me =
          await execute(
            yoga,
            `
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
            "customer-1",
          );

        assert.equal(
          code(me),
          undefined,
        );

        assert.equal(
          (
            me.data?.me as {
              email: string;
            }
          ).email,
          "customer-1@example.test",
        );
      },
    );

    it(
      "registers, rejects duplicates and validation failures, and logs in without credential detail leaks",
      async () => {
        const store =
          database();

        const yoga =
          await yogaFor(
            store,
          );

        const authDelegate =
          authPrisma.user as unknown as {
            create: (
              input: unknown,
            ) => Promise<User>;

            findUnique: (
              input: unknown,
            ) => Promise<User | null>;
          };

        const originalCreate =
          authDelegate.create;

        const originalFind =
          authDelegate.findUnique;

        authDelegate.create =
          store.client.user.create;

        authDelegate.findUnique =
          store.client.user.findUnique;

        try {
          const register =
            await execute(
              yoga,
              `
                mutation {
                  register(
                    input: {
                      name: "New User"
                      email: "new@example.test"
                      password: "securePassword123!"
                    }
                  ) {
                    id
                    email
                    role
                  }
                }
              `,
            );

          assert.equal(
            code(register),
            undefined,
          );

          assert.equal(
            (
              register.data
                ?.register as {
                role: string;
              }
            ).role,
            "CUSTOMER",
          );

          const duplicate =
            await execute(
              yoga,
              `
                mutation {
                  register(
                    input: {
                      name: "Again"
                      email: "new@example.test"
                      password: "securePassword123!"
                    }
                  ) {
                    id
                  }
                }
              `,
            );

          assert.equal(
            code(duplicate),
            "VALIDATION_ERROR",
          );

          const invalid =
            await execute(
              yoga,
              `
                mutation {
                  register(
                    input: {
                      name: "x"
                      email: "bad"
                      password: "short"
                    }
                  ) {
                    id
                  }
                }
              `,
            );

          assert.equal(
            code(invalid),
            "VALIDATION_ERROR",
          );

          const login =
            await execute(
              yoga,
              `
                mutation {
                  login(
                    input: {
                      email: "new@example.test"
                      password: "securePassword123!"
                    }
                  ) {
                    id
                  }
                }
              `,
            );

          assert.equal(
            code(login),
            undefined,
          );

          const invalidLogin =
            await execute(
              yoga,
              `
                mutation {
                  login(
                    input: {
                      email: "new@example.test"
                      password: "incorrectPassword123!"
                    }
                  ) {
                    id
                  }
                }
              `,
            );

          assert.equal(
            code(invalidLogin),
            "UNAUTHENTICATED",
          );
        } finally {
          authDelegate.create =
            originalCreate;

          authDelegate.findUnique =
            originalFind;
        }
      },
    );

    it(
      "applies ticket query authorization, filters, search, and cursors",
      async () => {
        const store =
          database();

        const yoga =
          await yogaFor(
            store,
          );

        const own =
          await execute(
            yoga,
            `
              query {
                tickets(
                  filter: {
                    status: OPEN
                    priority: HIGH
                  }
                  pagination: {
                    first: 1
                  }
                ) {
                  edges {
                    cursor
                    node {
                      id
                      title
                      priority
                    }
                  }
                  pageInfo {
                    hasNextPage
                    endCursor
                  }
                  totalCount
                }
              }
            `,
            "customer-1",
          );

        const ownConnection =
          own.data?.tickets as {
            edges: Array<{
              cursor: string;
              node: {
                id: string;
              };
            }>;
            pageInfo: {
              hasNextPage: boolean;
              endCursor: string | null;
            };
            totalCount: number;
          };

        assert.equal(
          ownConnection.edges[0]
            .node.id,
          "ticket-1",
        );

        assert.equal(
          ownConnection.totalCount,
          1,
        );

        const forbidden =
          await execute(
            yoga,
            `
              query {
                ticket(id: "ticket-2") {
                  id
                }
              }
            `,
            "customer-1",
          );

        assert.equal(
          code(forbidden),
          "FORBIDDEN",
        );

        const adminTicket =
          await execute(
            yoga,
            `
              query {
                ticket(id: "ticket-2") {
                  id
                }
              }
            `,
            "admin-1",
          );

        assert.equal(
          (
            adminTicket.data
              ?.ticket as {
              id: string;
            }
          ).id,
          "ticket-2",
        );

        const missing =
          await execute(
            yoga,
            `
              query {
                ticket(id: "missing") {
                  id
                }
              }
            `,
            "admin-1",
          );

        assert.equal(
          code(missing),
          "NOT_FOUND",
        );

        const search =
          await execute(
            yoga,
            `
              query {
                tickets(
                  filter: {
                    search: "VPN"
                  }
                ) {
                  edges {
                    node {
                      id
                    }
                  }
                }
              }
            `,
            "admin-1",
          );

        assert.equal(
          (
            search.data
              ?.tickets as {
              edges: Array<{
                node: {
                  id: string;
                };
              }>;
            }
          ).edges[0].node.id,
          "ticket-2",
        );
      },
    );

    it(
      "limits agents to assigned tickets while allowing administrators to query every user",
      async () => {
        const store =
          database();

        const yoga =
          await yogaFor(
            store,
          );

        const assigned =
          await execute(
            yoga,
            `
              query {
                tickets {
                  edges {
                    node {
                      id
                    }
                  }
                }
              }
            `,
            "agent-1",
          );

        assert.deepEqual(
          (
            assigned.data
              ?.tickets as {
              edges: Array<{
                node: {
                  id: string;
                };
              }>;
            }
          ).edges.map(
            (edge) =>
              edge.node.id,
          ),
          ["ticket-1"],
        );

        const forbidden =
          await execute(
            yoga,
            `
              query {
                ticket(id: "ticket-3") {
                  id
                }
              }
            `,
            "agent-1",
          );

        assert.equal(
          code(forbidden),
          "FORBIDDEN",
        );

        const all =
          await execute(
            yoga,
            `
              query {
                tickets {
                  totalCount
                }
              }
            `,
            "admin-1",
          );

        assert.equal(
          (
            all.data
              ?.tickets as {
              totalCount: number;
            }
          ).totalCount,
          3,
        );
      },
    );

    it(
      "creates and updates tickets through GraphQL",
      async () => {
        const store =
          database();

        const yoga =
          await yogaFor(
            store,
          );

        const created =
          await execute(
            yoga,
            `
              mutation CreateTicket(
                $input: CreateTicketInput!
              ) {
                createTicket(
                  input: $input
                ) {
                  id
                  title
                  description
                  priority
                  status
                }
              }
            `,
            "customer-1",
            {
              input: {
                title:
                  "New issue",
                description:
                  "A deterministic new issue",
              },
            },
          );

        assert.equal(
          code(created),
          undefined,
        );

        const createdTicket =
          created.data
            ?.createTicket as {
            id: string;
            title: string;
            description: string;
            priority: string;
            status: string;
          };

        assert.equal(
          createdTicket.title,
          "New issue",
        );

        assert.equal(
          createdTicket.description,
          "A deterministic new issue",
        );

        assert.equal(
          createdTicket.priority,
          "MEDIUM",
        );

        assert.equal(
          createdTicket.status,
          "OPEN",
        );

        const forbiddenUpdate =
          await execute(
            yoga,
            `
              mutation UpdateTicket(
                $input: UpdateTicketInput!
              ) {
                updateTicket(
                  input: $input
                ) {
                  id
                  title
                }
              }
            `,
            "customer-1",
            {
              input: {
                id:
                  "ticket-2",
                title:
                  "Nope",
              },
            },
          );

        assert.equal(
          code(forbiddenUpdate),
          "FORBIDDEN",
        );
      },
    );

    it(
      "handles assignment semantics through GraphQL",
      async () => {
        const store =
          database();

        const yoga =
          await yogaFor(
            store,
          );

        const invalidAssignment =
          await execute(
            yoga,
            `
              mutation AssignTicket(
                $input: AssignTicketInput!
              ) {
                assignTicket(
                  input: $input
                ) {
                  id
                }
              }
            `,
            "admin-1",
            {
              input: {
                ticketId:
                  "ticket-1",
                assigneeId:
                  "customer-2",
              },
            },
          );

        assert.equal(
          code(
            invalidAssignment,
          ),
          "INVALID_ASSIGNMENT",
        );

        const assigned =
          await execute(
            yoga,
            `
              mutation AssignTicket(
                $input: AssignTicketInput!
              ) {
                assignTicket(
                  input: $input
                ) {
                  id
                  assignee {
                    id
                  }
                }
              }
            `,
            "admin-1",
            {
              input: {
                ticketId:
                  "ticket-3",
                assigneeId:
                  "agent-1",
              },
            },
          );

        assert.equal(
          code(assigned),
          undefined,
        );

        assert.equal(
          (
            assigned.data
              ?.assignTicket as {
              assignee: {
                id: string;
              };
            }
          ).assignee.id,
          "agent-1",
        );

        const unassigned =
          await execute(
            yoga,
            `
              mutation AssignTicket(
                $input: AssignTicketInput!
              ) {
                assignTicket(
                  input: $input
                ) {
                  id
                  assignee {
                    id
                  }
                }
              }
            `,
            "admin-1",
            {
              input: {
                ticketId:
                  "ticket-3",
                assigneeId:
                  null,
              },
            },
          );

        assert.equal(
          code(unassigned),
          undefined,
        );

        assert.equal(
          (
            unassigned.data
              ?.assignTicket as {
              assignee: unknown;
            }
          ).assignee,
          null,
        );

        const omitted =
          await execute(
            yoga,
            `
              mutation {
                assignTicket(
                  input: {
                    ticketId: "ticket-1"
                  }
                ) {
                  id
                }
              }
            `,
            "admin-1",
          );

        assert.equal(
          code(omitted),
          "VALIDATION_ERROR",
        );

        const customerAssign =
          await execute(
            yoga,
            `
              mutation AssignTicket(
                $input: AssignTicketInput!
              ) {
                assignTicket(
                  input: $input
                ) {
                  id
                }
              }
            `,
            "customer-1",
            {
              input: {
                ticketId:
                  "ticket-1",
                assigneeId:
                  "agent-2",
              },
            },
          );

        assert.equal(
          code(customerAssign),
          "FORBIDDEN",
        );
      },
    );

    it(
      "enforces ticket lifecycle authorization and transitions",
      async () => {
        const store =
          database();

        const yoga =
          await yogaFor(
            store,
          );

        const customerAttempt =
          await execute(
            yoga,
            `
              mutation ChangeStatus(
                $input: ChangeTicketStatusInput!
              ) {
                changeTicketStatus(
                  input: $input
                ) {
                  id
                  status
                }
              }
            `,
            "customer-1",
            {
              input: {
                ticketId:
                  "ticket-1",
                status:
                  "OPEN",
              },
            },
          );

        assert.equal(
          code(customerAttempt),
          "FORBIDDEN",
        );

        const resolved =
          await execute(
            yoga,
            `
              mutation ChangeStatus(
                $input: ChangeTicketStatusInput!
              ) {
                changeTicketStatus(
                  input: $input
                ) {
                  id
                  status
                  resolvedAt
                }
              }
            `,
            "agent-1",
            {
              input: {
                ticketId:
                  "ticket-1",
                status:
                  "RESOLVED",
              },
            },
          );

        assert.equal(
          code(resolved),
          undefined,
        );

        assert.equal(
          (
            resolved.data
              ?.changeTicketStatus as {
              status: string;
            }
          ).status,
          "RESOLVED",
        );

        assert.ok(
          (
            resolved.data
              ?.changeTicketStatus as {
              resolvedAt:
                | string
                | null;
            }
          ).resolvedAt,
        );

        assert.equal(
          store.events.length,
          1,
        );

        const reopened =
          await execute(
            yoga,
            `
              mutation ChangeStatus(
                $input: ChangeTicketStatusInput!
              ) {
                changeTicketStatus(
                  input: $input
                ) {
                  id
                  status
                  resolvedAt
                }
              }
            `,
            "agent-1",
            {
              input: {
                ticketId:
                  "ticket-1",
                status:
                  "IN_PROGRESS",
              },
            },
          );

        assert.equal(
          code(reopened),
          undefined,
        );

        assert.equal(
          (
            reopened.data
              ?.changeTicketStatus as {
              resolvedAt:
                | string
                | null;
            }
          ).resolvedAt,
          null,
        );

        store.tickets[1].status =
          TicketStatus.CLOSED;

        const invalidTransition =
          await execute(
            yoga,
            `
              mutation ChangeStatus(
                $input: ChangeTicketStatusInput!
              ) {
                changeTicketStatus(
                  input: $input
                ) {
                  id
                  status
                }
              }
            `,
            "admin-1",
            {
              input: {
                ticketId:
                  "ticket-2",
                status:
                  "OPEN",
              },
            },
          );

        assert.equal(
          code(
            invalidTransition,
          ),
          "INVALID_TRANSITION",
        );

        const sameStatus =
          await execute(
            yoga,
            `
              mutation ChangeStatus(
                $input: ChangeTicketStatusInput!
              ) {
                changeTicketStatus(
                  input: $input
                ) {
                  id
                  status
                }
              }
            `,
            "agent-1",
            {
              input: {
                ticketId:
                  "ticket-1",
                status:
                  "IN_PROGRESS",
              },
            },
          );

        assert.equal(
          code(sameStatus),
          undefined,
        );

        assert.equal(
          (
            sameStatus.data
              ?.changeTicketStatus as {
              status: string;
            }
          ).status,
          "IN_PROGRESS",
        );
      },
    );

    it(
      "handles comments, first response, and SLA fields through GraphQL",
      async () => {
        const store =
          database();

        const yoga =
          await yogaFor(
            store,
          );

        const customerComment =
          await execute(
            yoga,
            `
              mutation AddComment(
                $input: AddCommentInput!
              ) {
                addComment(
                  input: $input
                ) {
                  id
                  body
                }
              }
            `,
            "customer-1",
            {
              input: {
                ticketId:
                  "ticket-1",
                body:
                  "Customer follow-up",
              },
            },
          );

        assert.equal(
          code(customerComment),
          undefined,
        );

        assert.equal(
          store.tickets[0]
            .firstRespondedAt,
          null,
        );

        const agentComment =
          await execute(
            yoga,
            `
              mutation AddComment(
                $input: AddCommentInput!
              ) {
                addComment(
                  input: $input
                ) {
                  id
                  body
                }
              }
            `,
            "agent-1",
            {
              input: {
                ticketId:
                  "ticket-1",
                body:
                  "Agent response",
              },
            },
          );

        assert.equal(
          code(agentComment),
          undefined,
        );

        const firstResponse =
          store.tickets[0]
            .firstRespondedAt;

        assert.ok(
          firstResponse,
        );

        const adminComment =
          await execute(
            yoga,
            `
              mutation AddComment(
                $input: AddCommentInput!
              ) {
                addComment(
                  input: $input
                ) {
                  id
                  body
                }
              }
            `,
            "admin-1",
            {
              input: {
                ticketId:
                  "ticket-1",
                body:
                  "Admin response",
              },
            },
          );

        assert.equal(
          code(adminComment),
          undefined,
        );

        assert.equal(
          store.tickets[0]
            .firstRespondedAt,
          firstResponse,
        );

        const forbiddenComment =
          await execute(
            yoga,
            `
              mutation AddComment(
                $input: AddCommentInput!
              ) {
                addComment(
                  input: $input
                ) {
                  id
                }
              }
            `,
            "customer-1",
            {
              input: {
                ticketId:
                  "ticket-2",
                body:
                  "No access",
              },
            },
          );

        assert.equal(
          code(
            forbiddenComment,
          ),
          "FORBIDDEN",
        );

        const ticket =
          await execute(
            yoga,
            `
              query {
                ticket(
                  id: "ticket-1"
                ) {
                  id
                  slaStatus
                  comments {
                    body
                  }
                }
              }
            `,
            "admin-1",
          );

        assert.equal(
          code(ticket),
          undefined,
        );

        assert.equal(
          (
            ticket.data
              ?.ticket as {
              slaStatus: string;
            }
          ).slaStatus,
          "MET",
        );
      },
    );
  },
);