import { useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  LogOut,
  MessageSquare,
  Plus,
  Search,
  Shield,
  UserRound,
  XCircle,
} from "lucide-react";
import { gql } from "./api";
import type {
  Comment,
  SlaStatus,
  Ticket,
  TicketConnection,
  TicketPriority,
  TicketStatus,
  User,
} from "./types";

type AuthMode = "login" | "register";

const TICKET_FIELDS = `
  id
  title
  description
  priority
  status
  createdAt
  updatedAt
  dueAt
  firstRespondedAt
  resolvedAt
  slaStatus
  creator { id name email role createdAt }
  assignee { id name email role createdAt }
  comments {
    id
    body
    createdAt
    ticketId
    author { id name email role createdAt }
  }
  events {
    id
    type
    fromValue
    toValue
    createdAt
    ticketId
    actor { id name email role createdAt }
  }
`;

const ME_QUERY = `
  query {
    me {
      id
      name
      email
      role
      createdAt
    }
  }
`;

const TICKETS_QUERY = `
  query Tickets($filter: TicketFilterInput, $pagination: PaginationInput) {
    tickets(filter: $filter, pagination: $pagination) {
      edges {
        cursor
        node {
          ${TICKET_FIELDS}
        }
      }
      pageInfo {
        hasNextPage
        hasPreviousPage
        startCursor
        endCursor
      }
      totalCount
    }
  }
`;

const TICKET_QUERY = `
  query Ticket($id: ID!) {
    ticket(id: $id) {
      ${TICKET_FIELDS}
    }
  }
`;

const USERS_QUERY = `
  query Users($role: Role) {
    users(role: $role) {
      id
      name
      email
      role
      createdAt
    }
  }
`;

const CREATE_TICKET = `
  mutation CreateTicket($input: CreateTicketInput!) {
    createTicket(input: $input) {
      ${TICKET_FIELDS}
    }
  }
`;

const UPDATE_TICKET = `
  mutation UpdateTicket($input: UpdateTicketInput!) {
    updateTicket(input: $input) {
      ${TICKET_FIELDS}
    }
  }
`;

const ASSIGN_TICKET = `
  mutation AssignTicket($input: AssignTicketInput!) {
    assignTicket(input: $input) {
      ${TICKET_FIELDS}
    }
  }
`;

const CHANGE_STATUS = `
  mutation ChangeStatus($input: ChangeTicketStatusInput!) {
    changeTicketStatus(input: $input) {
      ${TICKET_FIELDS}
    }
  }
`;

const ADD_COMMENT = `
  mutation AddComment($input: AddCommentInput!) {
    addComment(input: $input) {
      id
      body
      createdAt
      ticketId
      author {
        id
        name
        email
        role
        createdAt
      }
    }
  }
`;

const LOGIN = `
  mutation Login($input: LoginInput!) {
    login(input: $input) {
      id
      name
      email
      role
      createdAt
    }
  }
`;

const REGISTER = `
  mutation Register($input: RegisterInput!) {
    register(input: $input) {
      id
      name
      email
      role
      createdAt
    }
  }
`;

const LOGOUT = `
  mutation {
    logout
  }
`;

const priorityOptions: TicketPriority[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
];

const statusOptions: TicketStatus[] = [
  "OPEN",
  "IN_PROGRESS",
  "RESOLVED",
  "CLOSED",
];

const slaOptions: SlaStatus[] = [
  "ON_TRACK",
  "AT_RISK",
  "BREACHED",
  "MET",
];

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [error, setError] = useState("");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(
    null,
  );
  const [showCreate, setShowCreate] = useState(false);

  useEffect(() => {
    void gql<{ me: User | null }>(ME_QUERY)
      .then((data) => setUser(data.me))
      .catch(() => setUser(null))
      .finally(() => setLoadingAuth(false));
  }, []);

  async function handleAuth(
    mode: AuthMode,
    values: {
      name?: string;
      email: string;
      password: string;
    },
  ) {
    setError("");

    try {
      if (mode === "login") {
        const data = await gql<{ login: User }>(LOGIN, {
          input: {
            email: values.email,
            password: values.password,
          },
        });

        setUser(data.login);
      } else {
        const data = await gql<{ register: User }>(REGISTER, {
          input: {
            name: values.name ?? "",
            email: values.email,
            password: values.password,
          },
        });

        setUser(data.register);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }

  async function logout() {
    try {
      await gql<{ logout: boolean }>(LOGOUT);
    } finally {
      setUser(null);
      setSelectedTicketId(null);
    }
  }

  if (loadingAuth) {
    return <div className="loading-screen">Loading SupportDesk...</div>;
  }

  if (!user) {
    return (
      <AuthScreen
        mode={authMode}
        setMode={setAuthMode}
        error={error}
        onSubmit={handleAuth}
      />
    );
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <div className="brand">SupportDesk</div>
          <div className="brand-subtitle">Ticket & SLA Tracker</div>
        </div>

        <div className="user-menu">
          <div className="user-info">
            <strong>{user.name}</strong>
            <span>{user.role}</span>
          </div>

          <button
            className="icon-button"
            onClick={() => void logout()}
            title="Logout"
          >
            <LogOut size={18} />
          </button>
        </div>
      </header>

      <main className="main-content">
        {selectedTicketId ? (
          <TicketDetail
            ticketId={selectedTicketId}
            user={user}
            onBack={() => setSelectedTicketId(null)}
          />
        ) : (
          <Dashboard
            user={user}
            onSelectTicket={setSelectedTicketId}
            showCreate={showCreate}
            setShowCreate={setShowCreate}
          />
        )}
      </main>
    </div>
  );
}

function AuthScreen({
  mode,
  setMode,
  error,
  onSubmit,
}: {
  mode: AuthMode;
  setMode: (mode: AuthMode) => void;
  error: string;
  onSubmit: (
    mode: AuthMode,
    values: {
      name?: string;
      email: string;
      password: string;
    },
  ) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);

    try {
      await onSubmit(mode, {
        name,
        email,
        password,
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-intro">
        <span className="auth-kicker">Support operations workspace</span>
        <h2>Keep every promise to your customers.</h2>
        <p>
          A focused command center for tickets, ownership, and SLA health.
          Everything your team needs to move support forward.
        </p>
      </div>

      <div className="auth-card">
        <div className="auth-logo">
          <Shield size={28} />
        </div>

        <h1>SupportDesk</h1>

        <p className="muted">
          Manage support tickets, agents and SLA performance.
        </p>

        {error && <ErrorBox message={error} />}

        <form onSubmit={submit} className="form-stack">
          {mode === "register" && (
            <label>
              Name
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Your name"
                required
              />
            </label>
          )}

          <label>
            Email
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              required
            />
          </label>

          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Minimum 12 characters"
              minLength={12}
              required
            />
          </label>

          <button className="primary-button" disabled={busy}>
            {busy
              ? "Please wait..."
              : mode === "login"
                ? "Sign in"
                : "Create account"}
          </button>
        </form>

        <button
          className="text-button"
          onClick={() => {
            setMode(mode === "login" ? "register" : "login");
          }}
        >
          {mode === "login"
            ? "Don't have an account? Register"
            : "Already have an account? Sign in"}
        </button>
      </div>
    </div>
  );
}

function Dashboard({
  user,
  onSelectTicket,
  showCreate,
  setShowCreate,
}: {
  user: User;
  onSelectTicket: (id: string) => void;
  showCreate: boolean;
  setShowCreate: (value: boolean) => void;
}) {
  const [connection, setConnection] = useState<TicketConnection | null>(null);
  const [agents, setAgents] = useState<User[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<TicketStatus | "">("");
  const [priority, setPriority] = useState<TicketPriority | "">("");
  const [slaStatus, setSlaStatus] = useState<SlaStatus | "">("");
  const [cursor, setCursor] = useState<string | undefined>();
  const [, setPreviousCursor] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const canAssign = user.role === "ADMIN";

  async function loadTickets(after?: string, before?: string) {
    setLoading(true);
    setError("");

    try {
      const data = await gql<{ tickets: TicketConnection }>(
        TICKETS_QUERY,
        {
          filter: {
            ...(status ? { status } : {}),
            ...(priority ? { priority } : {}),
            ...(slaStatus ? { slaStatus } : {}),
            ...(search.trim() ? { search: search.trim() } : {}),
          },
          pagination: before
            ? {
                last: 10,
                before,
              }
            : {
                first: 10,
                ...(after ? { after } : {}),
              },
        },
      );

      setConnection(data.tickets);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTickets();
  }, [status, priority, slaStatus]);

  useEffect(() => {
    if (!canAssign) {
      return;
    }

    void gql<{ users: User[] }>(USERS_QUERY, { role: "AGENT" })
      .then((data) => setAgents(data.users))
      .catch(() => setAgents([]));
  }, [canAssign]);

  async function searchTickets(event: FormEvent) {
    event.preventDefault();

    setCursor(undefined);
    setPreviousCursor(undefined);

    await loadTickets();
  }

  async function nextPage() {
    if (!connection?.pageInfo.endCursor) {
      return;
    }

    setPreviousCursor(connection.pageInfo.startCursor ?? undefined);
    setCursor(connection.pageInfo.endCursor);

    await loadTickets(connection.pageInfo.endCursor);
  }

  async function previousPage() {
    if (!connection?.pageInfo.startCursor) {
      return;
    }

    setCursor(undefined);

    await loadTickets(
      undefined,
      connection.pageInfo.startCursor,
    );
  }

  const tickets = connection?.edges.map((edge) => edge.node) ?? [];

  const stats = useMemo(
    () => ({
      total: connection?.totalCount ?? 0,
      open: tickets.filter((ticket) => ticket.status === "OPEN").length,
      breached: tickets.filter(
        (ticket) => ticket.slaStatus === "BREACHED",
      ).length,
    }),
    [connection, tickets],
  );

  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Tickets</h1>

          <p className="muted">
            {user.role === "CUSTOMER"
              ? "Your support requests"
              : user.role === "AGENT"
                ? "Tickets assigned to you"
                : "All support tickets"}
          </p>
        </div>

        {user.role === "CUSTOMER" && (
          <button
            className="primary-button"
            onClick={() => setShowCreate(!showCreate)}
          >
            <Plus size={18} />
            New ticket
          </button>
        )}
      </div>

      {showCreate && (
        <CreateTicket
          onCreated={(ticket) => {
            setShowCreate(false);
            onSelectTicket(ticket.id);
          }}
          onCancel={() => setShowCreate(false)}
        />
      )}

      <div className="stats-grid">
        <StatCard
          label="Total"
          value={stats.total}
          icon={<MessageSquare />}
        />

        <StatCard
          label="Open · page"
          value={stats.open}
          icon={<Clock3 />}
        />

        <StatCard
          label="In progress · page"
          value={tickets.filter((ticket) => ticket.status === "IN_PROGRESS").length}
          icon={<Clock3 />}
        />

        <StatCard
          label="Resolved · page"
          value={tickets.filter((ticket) => ticket.status === "RESOLVED").length}
          icon={<CheckCircle2 />}
        />

        <StatCard
          label="SLA at risk · page"
          value={tickets.filter((ticket) => ticket.slaStatus === "AT_RISK").length}
          icon={<AlertCircle />}
        />

        <StatCard
          label="SLA breached · page"
          value={stats.breached}
          icon={<XCircle />}
        />
      </div>

      <div className="panel">
        <form className="filters" onSubmit={searchTickets}>
          <div className="search-wrapper">
            <Search size={18} />

            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search tickets..."
            />
          </div>

          <select
            value={status}
            onChange={(event) =>
              setStatus(event.target.value as TicketStatus | "")
            }
          >
            <option value="">All statuses</option>

            {statusOptions.map((value) => (
              <option key={value} value={value}>
                {formatEnum(value)}
              </option>
            ))}
          </select>

          <select
            value={priority}
            onChange={(event) =>
              setPriority(event.target.value as TicketPriority | "")
            }
          >
            <option value="">All priorities</option>

            {priorityOptions.map((value) => (
              <option key={value} value={value}>
                {formatEnum(value)}
              </option>
            ))}
          </select>

          <select
            value={slaStatus}
            onChange={(event) =>
              setSlaStatus(event.target.value as SlaStatus | "")
            }
          >
            <option value="">All SLA states</option>

            {slaOptions.map((value) => (
              <option key={value} value={value}>
                {formatEnum(value)}
              </option>
            ))}
          </select>

          <button className="secondary-button" type="submit">
            Search
          </button>
        </form>

        {error && <ErrorBox message={error} />}

        {loading ? (
          <div className="empty-state">Loading tickets...</div>
        ) : tickets.length === 0 ? (
          <div className="empty-state">
            <MessageSquare size={36} />

            <h3>No tickets found</h3>

            <p>Try changing your filters or create a new ticket.</p>
          </div>
        ) : (
          <div className="ticket-list">
            {tickets.map((ticket) => (
              <TicketRow
                key={ticket.id}
                ticket={ticket}
                agents={agents}
                canAssign={canAssign}
                onClick={() => onSelectTicket(ticket.id)}
                onUpdated={() => void loadTickets(cursor)}
              />
            ))}
          </div>
        )}

        {connection && (
          <div className="pagination">
            <span>{connection.totalCount} total tickets</span>

            <div>
              <button
                className="icon-button"
                disabled={!connection.pageInfo.hasPreviousPage}
                onClick={() => void previousPage()}
              >
                <ChevronLeft size={18} />
              </button>

              <button
                className="icon-button"
                disabled={!connection.pageInfo.hasNextPage}
                onClick={() => void nextPage()}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function TicketRow({
  ticket,
  agents,
  canAssign,
  onClick,
  onUpdated,
}: {
  ticket: Ticket;
  agents: User[];
  canAssign: boolean;
  onClick: () => void;
  onUpdated: () => void;
}) {
  async function assign(
    event: React.ChangeEvent<HTMLSelectElement>,
  ) {
    event.stopPropagation();

    try {
      await gql<{ assignTicket: Ticket }>(ASSIGN_TICKET, {
        input: {
          ticketId: ticket.id,
          assigneeId: event.target.value || null,
        },
      });

      onUpdated();
    } catch {
      // Detailed assignment errors are shown on the ticket detail page.
    }
  }

  return (
    <div className="ticket-row" onClick={onClick}>
      <div className="ticket-main">
        <div className="ticket-title-row">
          <strong>{ticket.title}</strong>

          <span
            className={`priority priority-${ticket.priority.toLowerCase()}`}
          >
            {ticket.priority}
          </span>
        </div>

        <p>{ticket.description}</p>

        <div className="ticket-meta">
          <span>{ticket.id.slice(0, 8)}</span>
          <span>{formatEnum(ticket.status)}</span>
          <span>Created {formatDate(ticket.createdAt)}</span>
          <span>By {ticket.creator.name}</span>
        </div>
      </div>

      <div className="ticket-side">
        <SlaBadge status={ticket.slaStatus} />

        {canAssign ? (
          <select
            value={ticket.assignee?.id ?? ""}
            onChange={(event) => void assign(event)}
            onClick={(event) => event.stopPropagation()}
          >
            <option value="">Unassigned</option>

            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="assignee">
            <UserRound size={14} />
            {ticket.assignee?.name ?? "Unassigned"}
          </span>
        )}
      </div>
    </div>
  );
}

function TicketDetail({
  ticketId,
  user,
  onBack,
}: {
  ticketId: string;
  user: User;
  onBack: () => void;
}) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [agents, setAgents] = useState<User[]>([]);
  const [comment, setComment] = useState("");
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editPriority, setEditPriority] =
    useState<TicketPriority>("MEDIUM");
  const [status, setStatus] = useState<TicketStatus>("OPEN");
  const [assigneeId, setAssigneeId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const canAdmin = user.role === "ADMIN";

  const canAgent =
    user.role === "AGENT" &&
    ticket?.assignee?.id === user.id;

  const canManage = canAdmin || canAgent;

  const canCustomerEdit =
    user.role === "CUSTOMER" &&
    ticket?.creator.id === user.id &&
    ticket.status === "OPEN";

  async function loadTicket() {
    setLoading(true);

    try {
      const data = await gql<{ ticket: Ticket | null }>(
        TICKET_QUERY,
        {
          id: ticketId,
        },
      );

      if (!data.ticket) {
        throw new Error("Ticket not found.");
      }

      setTicket(data.ticket);
      setEditTitle(data.ticket.title);
      setEditDescription(data.ticket.description);
      setEditPriority(data.ticket.priority);
      setStatus(data.ticket.status);
      setAssigneeId(data.ticket.assignee?.id ?? "");
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadTicket();
  }, [ticketId]);

  useEffect(() => {
    if (!canAdmin) {
      return;
    }

    void gql<{ users: User[] }>(
      USERS_QUERY,
      {
        role: "AGENT",
      },
    )
      .then((data) => setAgents(data.users))
      .catch(() => setAgents([]));
  }, [canAdmin]);

  async function saveTicket() {
    if (!ticket) {
      return;
    }

    setSaving(true);
    setError("");

    try {
      const data = await gql<{ updateTicket: Ticket }>(
        UPDATE_TICKET,
        {
          input: {
            id: ticket.id,
            title: editTitle,
            description: editDescription,
            ...(canManage
              ? {
                  priority: editPriority,
                }
              : {}),
          },
        },
      );

      setTicket(data.updateTicket);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus() {
    if (!ticket || !canManage) {
      return;
    }

    setSaving(true);
    setError("");

    try {
      const data = await gql<{ changeTicketStatus: Ticket }>(
        CHANGE_STATUS,
        {
          input: {
            ticketId: ticket.id,
            status,
          },
        },
      );

      setTicket(data.changeTicketStatus);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function assign() {
    if (!ticket || !canAdmin) {
      return;
    }

    setSaving(true);
    setError("");

    try {
      const data = await gql<{ assignTicket: Ticket }>(
        ASSIGN_TICKET,
        {
          input: {
            ticketId: ticket.id,
            assigneeId: assigneeId || null,
          },
        },
      );

      setTicket(data.assignTicket);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function addComment(event: FormEvent) {
    event.preventDefault();

    if (!ticket || !comment.trim()) {
      return;
    }

    setSaving(true);
    setError("");

    try {
      await gql<{ addComment: Comment }>(
        ADD_COMMENT,
        {
          input: {
            ticketId: ticket.id,
            body: comment.trim(),
          },
        },
      );

      setComment("");

      await loadTicket();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div className="empty-state">
        Loading ticket...
      </div>
    );
  }

  if (!ticket) {
    return (
      <>
        <button
          className="secondary-button"
          onClick={onBack}
        >
          <ChevronLeft size={18} />
          Back
        </button>

        <ErrorBox
          message={error || "Ticket not found."}
        />
      </>
    );
  }

  return (
    <>
      <button
        className="back-button"
        onClick={onBack}
      >
        <ChevronLeft size={18} />
        Back to tickets
      </button>

      {error && <ErrorBox message={error} />}

      <div className="detail-grid">
        <section className="panel detail-main">
          <div className="detail-header">
            <div>
              <span className="eyebrow">
                Ticket #{ticket.id.slice(0, 8)}
              </span>

              <h1>{ticket.title}</h1>
            </div>

            <SlaBadge status={ticket.slaStatus} />
          </div>

          <div className="detail-badges">
            <span
              className={`status status-${ticket.status.toLowerCase()}`}
            >
              {formatEnum(ticket.status)}
            </span>

            <span
              className={`priority priority-${ticket.priority.toLowerCase()}`}
            >
              {ticket.priority}
            </span>
          </div>

          <div className="description">
            <h3>Description</h3>
            <p>{ticket.description}</p>
          </div>

          <div className="sla-card">
            <div>
              <span>SLA deadline</span>
              <strong>{formatDate(ticket.dueAt)}</strong>
            </div>

            <div>
              <span>First response</span>
              <strong>
                {ticket.firstRespondedAt
                  ? formatDate(ticket.firstRespondedAt)
                  : "Not responded"}
              </strong>
            </div>

            <div>
              <span>Resolved</span>
              <strong>
                {ticket.resolvedAt
                  ? formatDate(ticket.resolvedAt)
                  : "—"}
              </strong>
            </div>
          </div>

          {(canManage || canCustomerEdit) && (
            <div className="edit-section">
              <h3>Update ticket</h3>

              <label>
                Title

                <input
                  value={editTitle}
                  onChange={(event) =>
                    setEditTitle(event.target.value)
                  }
                />
              </label>

              <label>
                Description

                <textarea
                  value={editDescription}
                  onChange={(event) =>
                    setEditDescription(
                      event.target.value,
                    )
                  }
                  rows={5}
                />
              </label>

              {canManage && (
                <label>
                  Priority

                  <select
                    value={editPriority}
                    onChange={(event) =>
                      setEditPriority(
                        event.target
                          .value as TicketPriority,
                      )
                    }
                  >
                    {priorityOptions.map(
                      (value) => (
                        <option
                          key={value}
                          value={value}
                        >
                          {formatEnum(value)}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              )}

              <button
                className="primary-button"
                disabled={saving}
                onClick={() => void saveTicket()}
              >
                Save changes
              </button>
            </div>
          )}

          <div className="comments-section">
            <h3>Comments</h3>

            {ticket.comments.length === 0 ? (
              <p className="muted">
                No comments yet.
              </p>
            ) : (
              <div className="comments">
                {ticket.comments.map(
                  (item) => (
                    <div
                      className="comment"
                      key={item.id}
                    >
                      <div className="comment-avatar">
                        {item.author.name
                          .charAt(0)
                          .toUpperCase()}
                      </div>

                      <div>
                        <div className="comment-header">
                          <strong>
                            {item.author.name}
                          </strong>

                          <span>
                            {formatDate(
                              item.createdAt,
                            )}
                          </span>
                        </div>

                        <p>{item.body}</p>
                      </div>
                    </div>
                  ),
                )}
              </div>
            )}

            <form
              onSubmit={addComment}
              className="comment-form"
            >
              <textarea
                value={comment}
                onChange={(event) =>
                  setComment(event.target.value)
                }
                placeholder="Write a comment..."
                rows={3}
                required
              />

              <button
                className="primary-button"
                disabled={saving}
              >
                Add comment
              </button>
            </form>
          </div>
        </section>

        <aside className="panel sidebar-panel">
          <h3>Ticket management</h3>

          <div className="info-list">
            <div>
              <span>Creator</span>
              <strong>
                {ticket.creator.name}
              </strong>
            </div>

            <div>
              <span>Email</span>
              <strong>
                {ticket.creator.email}
              </strong>
            </div>

            <div>
              <span>Assignee</span>
              <strong>
                {ticket.assignee?.name ??
                  "Unassigned"}
              </strong>
            </div>

            <div>
              <span>Created</span>
              <strong>
                {formatDate(ticket.createdAt)}
              </strong>
            </div>
          </div>

          {canManage && (
            <div className="management-controls">
              <label>
                Status

                <select
                  value={status}
                  onChange={(event) =>
                    setStatus(
                      event.target
                        .value as TicketStatus,
                    )
                  }
                >
                  {statusOptions.map(
                    (value) => (
                      <option
                        key={value}
                        value={value}
                      >
                        {formatEnum(value)}
                      </option>
                    ),
                  )}
                </select>
              </label>

              <button
                className="secondary-button full-width"
                disabled={
                  saving ||
                  status === ticket.status
                }
                onClick={() =>
                  void changeStatus()
                }
              >
                Update status
              </button>
            </div>
          )}

          {canAdmin && (
            <div className="management-controls">
              <label>
                Assign agent

                <select
                  value={assigneeId}
                  onChange={(event) =>
                    setAssigneeId(
                      event.target.value,
                    )
                  }
                >
                  <option value="">
                    Unassigned
                  </option>

                  {agents.map(
                    (agent) => (
                      <option
                        key={agent.id}
                        value={agent.id}
                      >
                        {agent.name}
                      </option>
                    ),
                  )}
                </select>
              </label>

              <button
                className="secondary-button full-width"
                disabled={saving}
                onClick={() => void assign()}
              >
                Save assignment
              </button>
            </div>
          )}

          <div className="events-section">
            <h3>Activity</h3>

            {ticket.events.length === 0 ? (
              <p className="muted">
                No lifecycle events.
              </p>
            ) : (
              ticket.events.map(
                (event) => (
                  <div
                    className="event"
                    key={event.id}
                  >
                    <CheckCircle2 size={15} />

                    <div>
                      <strong>
                        {formatEnum(
                          event.type,
                        )}
                      </strong>

                      <span>
                        {event.actor.name} ·{" "}
                        {formatDate(
                          event.createdAt,
                        )}
                      </span>
                    </div>
                  </div>
                ),
              )
            )}
          </div>
        </aside>
      </div>
    </>
  );
}

function CreateTicket({
  onCreated,
  onCancel,
}: {
  onCreated: (ticket: Ticket) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState("");
  const [description, setDescription] =
    useState("");
  const [priority, setPriority] =
    useState<TicketPriority>("MEDIUM");
  const [loading, setLoading] =
    useState(false);
  const [error, setError] =
    useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();

    setLoading(true);
    setError("");

    try {
      const data =
        await gql<{ createTicket: Ticket }>(
          CREATE_TICKET,
          {
            input: {
              title,
              description,
              priority,
            },
          },
        );

      onCreated(data.createTicket);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="panel create-panel">
      <div className="section-heading">
        <div>
          <h2>Create support ticket</h2>

          <p className="muted">
            Describe the issue and we'll track
            the SLA.
          </p>
        </div>

        <button
          className="icon-button"
          onClick={onCancel}
        >
          <XCircle size={19} />
        </button>
      </div>

      {error && <ErrorBox message={error} />}

      <form
        onSubmit={submit}
        className="create-form"
      >
        <label>
          Title

          <input
            value={title}
            onChange={(event) =>
              setTitle(event.target.value)
            }
            placeholder="What do you need help with?"
            minLength={3}
            maxLength={200}
            required
          />
        </label>

        <label>
          Description

          <textarea
            value={description}
            onChange={(event) =>
              setDescription(
                event.target.value,
              )
            }
            placeholder="Explain the problem..."
            minLength={5}
            rows={6}
            required
          />
        </label>

        <label>
          Priority

          <select
            value={priority}
            onChange={(event) =>
              setPriority(
                event.target
                  .value as TicketPriority,
              )
            }
          >
            {priorityOptions.map(
              (value) => (
                <option
                  key={value}
                  value={value}
                >
                  {formatEnum(value)}
                </option>
              ),
            )}
          </select>
        </label>

        <div className="button-row">
          <button
            type="button"
            className="secondary-button"
            onClick={onCancel}
          >
            Cancel
          </button>

          <button
            className="primary-button"
            disabled={loading}
          >
            {loading
              ? "Creating..."
              : "Create ticket"}
          </button>
        </div>
      </form>
    </div>
  );
}

function StatCard({
  label,
  value,
  icon,
}: {
  label: string;
  value: number;
  icon: ReactNode;
}) {
  return (
    <div className="stat-card">
      <div className="stat-icon">
        {icon}
      </div>

      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  );
}

function SlaBadge({
  status,
}: {
  status: SlaStatus;
}) {
  return (
    <span
      className={`sla sla-${status.toLowerCase()}`}
    >
      {status === "ON_TRACK" && (
        <CheckCircle2 size={14} />
      )}

      {status === "AT_RISK" && (
        <Clock3 size={14} />
      )}

      {status === "BREACHED" && (
        <XCircle size={14} />
      )}

      {status === "MET" && (
        <CheckCircle2 size={14} />
      )}

      {formatEnum(status)}
    </span>
  );
}

function ErrorBox({
  message,
}: {
  message: string;
}) {
  return (
    <div className="error-box">
      <AlertCircle size={17} />
      <span>{message}</span>
    </div>
  );
}

function formatEnum(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .map(
      (part) =>
        part.charAt(0).toUpperCase() +
        part.slice(1),
    )
    .join(" ");
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString();
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return "Something went wrong. Please try again.";
}

export default App;