import type { ContactInput } from "../../shared/contact";
import type { Band, CommunityInfo, RegionsResponse, ReportInput, SpecialEvent, SubmitDanceInput, TagKind, Venue } from "../../shared/types";

const CLIENT_KEY = "swingmap.clientId";

function randomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `c${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

let cachedClientId: string | null = null;

/** Anonymous per-browser id so one-tap votes and confirmations count once. */
export function getClientId(): string {
  if (cachedClientId) return cachedClientId;
  try {
    const existing = localStorage.getItem(CLIENT_KEY);
    if (existing && /^[A-Za-z0-9_-]{8,64}$/.test(existing)) return (cachedClientId = existing);
    const fresh = randomId();
    localStorage.setItem(CLIENT_KEY, fresh);
    return (cachedClientId = fresh);
  } catch {
    return (cachedClientId = randomId());
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: {
        "content-type": "application/json",
        "x-client-id": getClientId(),
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError("Can't reach SwingDanceSpot right now — check your connection.", 0);
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string; fields?: Record<string, string> };
  if (!res.ok) throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status, body.fields ?? {});
  return body as T;
}

export const api = {
  venues: () => request<{ venues: Venue[] }>("/api/venues"),
  bands: () => request<{ bands: Band[] }>("/api/bands"),
  events: () => request<{ events: SpecialEvent[] }>("/api/events"),
  regions: () => request<RegionsResponse>("/api/regions"),
  confirm: (id: string) =>
    request<{ alreadyConfirmed: boolean; community: CommunityInfo }>(`/api/venues/${encodeURIComponent(id)}/confirm`, {
      method: "POST",
    }),
  vote: (id: string, kind: TagKind, value: string) =>
    request<{ community: CommunityInfo }>(`/api/venues/${encodeURIComponent(id)}/tags`, {
      method: "POST",
      body: JSON.stringify({ kind, value }),
    }),
  report: (id: string, input: ReportInput) =>
    request<{ community: CommunityInfo }>(`/api/venues/${encodeURIComponent(id)}/reports`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
  contact: (input: ContactInput) =>
    request<{ id: string | null; ok: true }>("/api/contact", { method: "POST", body: JSON.stringify(input) }),
  submit: (input: SubmitDanceInput) =>
    request<{ venue: Venue }>("/api/venues", { method: "POST", body: JSON.stringify(input) }),
};
