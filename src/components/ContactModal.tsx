import { CheckCircle2, LoaderCircle, Send } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { CONTACT_TOPIC_OPTIONS, type ContactTopic } from "../../shared/contact";
import { ApiError, api } from "../lib/api";
import { Modal } from "./Modal";
import { X_PROFILE_URL, XLogo } from "./XLink";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface ContactModalProps {
  open: boolean;
  onClose: () => void;
}

export function ContactModal({ open, onClose }: ContactModalProps) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [topic, setTopic] = useState<ContactTopic>("general");
  const [message, setMessage] = useState("");
  const [website, setWebsite] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setEmail("");
    setTopic("general");
    setMessage("");
    setWebsite("");
    setErrors({});
    setSent(false);
  }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = "Please add your name";
    else if (name.trim().length > 100) next.name = "Name must be 100 characters or fewer";
    if (!email.trim()) next.email = "Please add your email so we can reply";
    else if (email.trim().length > 160 || !EMAIL_PATTERN.test(email.trim()))
      next.email = "That doesn't look like an email address";
    if (message.trim().length < 5) next.message = "Please write at least 5 characters";
    else if (message.trim().length > 2000) next.message = "Message must be 2,000 characters or fewer";
    if (Object.keys(next).length) {
      setErrors(next);
      return;
    }
    setPending(true);
    setErrors({});
    try {
      await api.contact({ name: name.trim(), email: email.trim(), topic, message: message.trim(), website });
      setSent(true);
    } catch (error) {
      setErrors(error instanceof ApiError ? { form: error.message, ...error.fields } : { form: "Something went wrong" });
    } finally {
      setPending(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Contact SwingDanceSpot"
      subtitle="Questions about swing venues anywhere in the USA, band updates, partnerships, or feedback? Send a note below."
      testId="contact-modal"
      footer={
        sent ? undefined : (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-ink-3">Your email is only used to reply to you.</p>
            <button
              type="submit"
              form="contact-form"
              disabled={pending}
              data-testid="contact-send"
              className="inline-flex shrink-0 items-center gap-2 rounded-full bg-ember px-5 py-2.5 text-sm font-semibold text-white hover:bg-ember-dark disabled:opacity-60"
            >
              {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Send className="size-4" />}
              Send Message
            </button>
          </div>
        )
      }
    >
      <div className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
        <span>Follow us on X:</span>
        <a
          href={X_PROFILE_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="SwingDanceSpot on X"
          data-testid="contact-x-link"
          className="inline-flex items-center gap-1.5 rounded-full border border-line-2 bg-card px-2.5 py-1 font-semibold text-ink transition hover:border-ink"
        >
          <XLogo className="size-3.5" />
          @SwingDanceSpot
        </a>
      </div>
      {sent ? (
        <div className="py-6 text-center" data-testid="contact-success">
          <CheckCircle2 className="mx-auto size-12 text-sage" />
          <h3 className="mt-3 font-display text-2xl font-semibold">Thanks! Your message has been sent.</h3>
          <p className="mx-auto mt-1 max-w-xs text-sm text-ink-2">We'll get back to you at {email.trim()} if it needs a reply.</p>
          <button
            type="button"
            onClick={onClose}
            className="mt-6 rounded-full bg-ink px-6 py-2.5 text-sm font-semibold text-white"
          >
            Done
          </button>
        </div>
      ) : (
        <form id="contact-form" onSubmit={submit} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold">Name</span>
              <input
                className="field w-full"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                autoComplete="name"
                aria-invalid={Boolean(errors.name)}
                data-testid="contact-name"
              />
              {errors.name && <span className="mt-1 block text-xs font-medium text-alert">{errors.name}</span>}
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold">Email</span>
              <input
                type="email"
                className="field w-full"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={160}
                autoComplete="email"
                aria-invalid={Boolean(errors.email)}
                data-testid="contact-email"
              />
              {errors.email && <span className="mt-1 block text-xs font-medium text-alert">{errors.email}</span>}
            </label>
          </div>
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">Topic</span>
            <select
              className="field w-full"
              value={topic}
              onChange={(e) => setTopic(e.target.value as ContactTopic)}
              data-testid="contact-topic"
            >
              {CONTACT_TOPIC_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">Message</span>
            <textarea
              className="field min-h-[120px] w-full resize-y"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={2000}
              placeholder="Tell us what's on your mind…"
              aria-invalid={Boolean(errors.message)}
              data-testid="contact-message"
            />
            <span className="mt-1 flex justify-between text-xs">
              <span className="font-medium text-alert">{errors.message ?? ""}</span>
              <span className="text-ink-3">{message.length}/2000</span>
            </span>
          </label>
          {/* Honeypot: hidden from people, tempting for bots. */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label>
              Website
              <input
                type="text"
                name="website"
                tabIndex={-1}
                autoComplete="off"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
              />
            </label>
          </div>
          {errors.form && <p className="rounded-lg bg-alert-soft px-3 py-2 text-sm text-alert">{errors.form}</p>}
        </form>
      )}
    </Modal>
  );
}
