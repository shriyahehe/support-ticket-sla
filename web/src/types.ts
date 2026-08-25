export type Role = "ADMIN" | "AGENT" | "CUSTOMER";

export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";

export type TicketStatus =
  | "OPEN"
  | "IN_PROGRESS"
  | "RESOLVED"
  | "CLOSED";

export type SlaStatus =
  | "ON_TRACK"
  | "AT_RISK"
  | "BREACHED"
  | "MET";

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  createdAt: string;
}

export interface Comment {
  id: string;
  body: string;
  createdAt: string;
  ticketId: string;
  author: User;
}

export interface TicketEvent {
  id: string;
  type: "ASSIGNED" | "UNASSIGNED" | "STATUS_CHANGED";
  fromValue: string | null;
  toValue: string | null;
  createdAt: string;
  ticketId: string;
  actor: User;
}

export interface Ticket {
  id: string;
  title: string;
  description: string;
  priority: TicketPriority;
  status: TicketStatus;
  createdAt: string;
  updatedAt: string;
  dueAt: string;
  firstRespondedAt: string | null;
  resolvedAt: string | null;
  creator: User;
  assignee: User | null;
  comments: Comment[];
  events: TicketEvent[];
  slaStatus: SlaStatus;
}

export interface PageInfo {
  hasNextPage: boolean;
  hasPreviousPage: boolean;
  startCursor: string | null;
  endCursor: string | null;
}

export interface TicketEdge {
  cursor: string;
  node: Ticket;
}

export interface TicketConnection {
  edges: TicketEdge[];
  pageInfo: PageInfo;
  totalCount: number;
}