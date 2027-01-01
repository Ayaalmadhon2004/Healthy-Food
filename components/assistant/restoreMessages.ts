import type { ChatMessage } from "./types";

const STATUSES: ReadonlySet<string> = new Set(["streaming", "done", "stopped", "error"]);

function isMessage(value: unknown): value is ChatMessage {
  if (!value || typeof value !== "object") return false;
  const m = value as Partial<ChatMessage>;
  return typeof m.id === "string" && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && Array.isArray(m.citations) && STATUSES.has(m.status ?? "");
}

/** The saved conversation, or [] when there is none or it cannot be read. A reply cut off by the reload reads as stopped. */
export function restoreMessages(saved: string | null): ChatMessage[] {
  if (!saved) return [];
  try {
    const value: unknown = JSON.parse(saved);
    if (!Array.isArray(value) || !value.every(isMessage)) return [];
    return value.map((m) => (m.status === "streaming" ? { ...m, status: "stopped" } : m));
  } catch {
    return [];
  }
}
