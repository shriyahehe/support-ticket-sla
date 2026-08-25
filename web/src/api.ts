const API_URL =
  import.meta.env.VITE_API_URL ?? "http://localhost:4000/graphql";

interface GraphQLErrorItem {
  message: string;
  extensions?: {
    code?: string;
  };
}

interface GraphQLResponse<T> {
  data?: T;
  errors?: GraphQLErrorItem[];
}

export async function gql<T>(
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(API_URL, {
    method: "POST",
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query,
      variables,
    }),
  });

  const payload = (await response.json()) as GraphQLResponse<T>;

  if (payload.errors && payload.errors.length > 0) {
    const firstError = payload.errors[0];
    const code = firstError.extensions?.code;

    throw new Error(
      code ? `${firstError.message} [${code}]` : firstError.message,
    );
  }

  if (!response.ok) {
    throw new Error("The server returned an unexpected response.");
  }

  if (!payload.data) {
    throw new Error("The server returned no data.");
  }

  return payload.data;
}