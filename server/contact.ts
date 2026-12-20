import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

export const CONTACT_TOPICS = ["general", "venue_band_tip", "partnership", "bug"] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];
export const CONTACT_STATUSES = ["unread", "read", "resolved"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  topic: ContactTopic;
  message: string;
  status: ContactStatus;
  createdAt: string;
  readAt: string | null;
}

export interface ContactCounts {
  unread: number;
  read: number;
  resolved: number;
  total: number;
}

interface Row {
  id: string;
  name: string;
  email: string;
  topic: ContactTopic;
  message: string;
  status: ContactStatus;
  created_at: string;
  read_at: string | null;
}

const COLUMNS = "id, name, email, topic, message, status, created_at, read_at";

function toMessage(row: Row): ContactMessage {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    topic: row.topic,
    message: row.message,
    status: row.status,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}

export function createContactStore(db: DatabaseSync) {
  const insert = db.prepare(
    "INSERT INTO contact_messages (id, name, email, topic, message, status, created_at) VALUES (?, ?, ?, ?, ?, 'unread', ?)",
  );
  const byId = db.prepare(`SELECT ${COLUMNS} FROM contact_messages WHERE id = ?`);
  const all = db.prepare(`SELECT ${COLUMNS} FROM contact_messages ORDER BY created_at DESC, rowid DESC`);
  const byStatus = db.prepare(
    `SELECT ${COLUMNS} FROM contact_messages WHERE status = ? ORDER BY created_at DESC, rowid DESC`,
  );
  const update = db.prepare("UPDATE contact_messages SET status = ?, read_at = ? WHERE id = ?");
  const remove = db.prepare("DELETE FROM contact_messages WHERE id = ?");
  const grouped = db.prepare("SELECT status, COUNT(*) AS c FROM contact_messages GROUP BY status");

  const get = (id: string): ContactMessage | null => {
    const row = byId.get(id) as Row | undefined;
    return row ? toMessage(row) : null;
  };

  return {
    add(input: { name: string; email: string; topic: ContactTopic; message: string }): ContactMessage {
      const id = randomUUID();
      insert.run(id, input.name, input.email, input.topic, input.message, new Date().toISOString());
      return get(id)!;
    },
    list(status: ContactStatus | "all" = "all"): ContactMessage[] {
      const rows = (status === "all" ? all.all() : byStatus.all(status)) as unknown as Row[];
      return rows.map(toMessage);
    },
    get,
    counts(): ContactCounts {
      const counts: ContactCounts = { unread: 0, read: 0, resolved: 0, total: 0 };
      for (const row of grouped.all() as { status: ContactStatus; c: number }[]) {
        counts[row.status] = Number(row.c);
        counts.total += Number(row.c);
      }
      return counts;
    },
    /** Sets a new status; read_at is stamped the first time a message leaves 'unread'. */
    setStatus(id: string, status: ContactStatus): ContactMessage | null {
      const current = get(id);
      if (!current) return null;
      let readAt = current.readAt;
      if (current.status === "unread" && status !== "unread" && !readAt) readAt = new Date().toISOString();
      if (status === "unread") readAt = null;
      update.run(status, readAt, id);
      return get(id);
    },
    delete(id: string): boolean {
      return Number(remove.run(id).changes) > 0;
    },
  };
}

export type ContactStore = ReturnType<typeof createContactStore>;
