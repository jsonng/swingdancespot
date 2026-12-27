import { slugify } from "../../shared/slug";

/** Fire-and-forget beacon for main-map state / city filter selections (30-day views on /stats). */
export function sendSceneView(type: "state" | "city", key: string): void {
  if (!key || typeof window === "undefined") return;
  try {
    const body = JSON.stringify({ type, key });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([body], { type: "application/json" });
      if (navigator.sendBeacon("/api/stats/view", blob)) return;
    }
    void fetch("/api/stats/view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // tracking must never break the UI
  }
}

/** City / metro view key, matching the server: `${slugify(name)}-${state}`. */
export function cityViewKeyFor(name: string, state: string): string {
  return `${slugify(name)}-${state.toLowerCase()}`;
}
