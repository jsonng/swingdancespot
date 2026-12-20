/** Topics accepted by the public SwingDanceSpot contact form. */
export const CONTACT_TOPIC_OPTIONS = [
  { value: "general", label: "General question" },
  { value: "venue_band_tip", label: "Venue or band tip" },
  { value: "partnership", label: "Partnership / event promo" },
  { value: "bug", label: "Bug report" },
] as const;
export type ContactTopic = (typeof CONTACT_TOPIC_OPTIONS)[number]["value"];
export type ContactStatus = "unread" | "read" | "resolved";

export interface ContactInput {
  name: string;
  email: string;
  topic: ContactTopic;
  message: string;
  /** Honeypot — humans leave this empty. */
  website?: string;
}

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
