import { GraphQLError } from "graphql";

export enum ErrorCode {
  UNAUTHENTICATED = "UNAUTHENTICATED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  BAD_USER_INPUT = "BAD_USER_INPUT",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  INVALID_TRANSITION = "INVALID_TRANSITION",
  INVALID_ASSIGNMENT = "INVALID_ASSIGNMENT",
}

export function unauthenticatedError(message = "Authentication required."): GraphQLError {
  return new GraphQLError(message, {
    extensions: {
      code: ErrorCode.UNAUTHENTICATED,
      http: { status: 401 },
    },
  });
}

export function forbiddenError(message = "You do not have permission to perform this action."): GraphQLError {
  return new GraphQLError(message, {
    extensions: {
      code: ErrorCode.FORBIDDEN,
      http: { status: 403 },
    },
  });
}

export function notFoundError(message = "Resource not found."): GraphQLError {
  return new GraphQLError(message, {
    extensions: {
      code: ErrorCode.NOT_FOUND,
      http: { status: 404 },
    },
  });
}

export function validationError(message: string, details?: unknown): GraphQLError {
  return new GraphQLError(message, {
    extensions: {
      code: ErrorCode.VALIDATION_ERROR,
      details,
      http: { status: 400 },
    },
  });
}

export function invalidTransitionError(from: string, to: string): GraphQLError {
  return new GraphQLError(`Cannot transition ticket status from ${from} to ${to}.`, {
    extensions: {
      code: ErrorCode.INVALID_TRANSITION,
      http: { status: 400 },
    },
  });
}

export function invalidAssignmentError(message: string): GraphQLError {
  return new GraphQLError(message, {
    extensions: {
      code: ErrorCode.INVALID_ASSIGNMENT,
      http: { status: 400 },
    },
  });
}
