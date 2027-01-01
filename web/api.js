// Transport only. Every failure becomes an ApiError with a kind the UI can show.
export class ApiError extends Error {
  constructor(kind, message, status) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}
const KIND = {
  400: "rejected",
  401: "expired",
  403: "rejected",
  409: "rejected",
};
export async function api(path, body) {
  let r;
  try {
    r = await fetch("/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        ...(sessionStorage.token
          ? { Authorization: "Bearer " + sessionStorage.token }
          : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new ApiError("disconnected", "The archive cannot be reached.");
  }
  const text = await r.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiError("disconnected", "The archive sent an unreadable reply.");
  }
  if (!r.ok)
    throw new ApiError(
      path === "login" ? "rejected" : KIND[r.status] || "disconnected",
      data?.message || r.statusText,
      r.status,
    );
  return data;
}
