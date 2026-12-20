import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp, resetContactRateLimits } from "../server/app";
import { openDatabase } from "../server/db";
import { createStore } from "../server/store";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingspan-contact-"));
const dbFile = path.join(tmp, "contact.db");
const db = openDatabase(dbFile);
const store = createStore(db);
const PASS = "test-passcode";
const app = createApp({ store, adminPasscode: PASS, requireAdminPasscode: true });
const admin = { "x-admin-passcode": PASS };

afterAll(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

beforeEach(() => {
  resetContactRateLimits();
  db.exec("DELETE FROM contact_messages");
});

const valid = { name: "Jane Doe", email: "jane@example.com", topic: "partnership", message: "Hello, we'd love to partner on an event." };

describe("contact form", () => {
  it("creates the contact_messages table and keeps 489 venues and 171 bands", () => {
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as { name: string }[]).map((t) => t.name);
    expect(tables).toContain("contact_messages");
    expect((db.prepare("SELECT COUNT(*) c FROM venues WHERE origin='seed'").get() as { c: number }).c).toBe(489);
    expect((db.prepare("SELECT COUNT(*) c FROM bands").get() as { c: number }).c).toBe(171);
  });

  it("POST /api/contact stores a valid message as unread and returns 201", async () => {
    const res = await request(app).post("/api/contact").send(valid);
    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(typeof res.body.id).toBe("string");
    const saved = store.contact.get(res.body.id)!;
    expect(saved).toMatchObject({ name: "Jane Doe", email: "jane@example.com", topic: "partnership", status: "unread", readAt: null });
  });

  it("defaults unknown or missing topics to general", async () => {
    const a = await request(app).post("/api/contact").send({ ...valid, topic: "spam-me" });
    const b = await request(app).post("/api/contact").send({ name: valid.name, email: valid.email, message: valid.message });
    expect(store.contact.get(a.body.id)!.topic).toBe("general");
    expect(store.contact.get(b.body.id)!.topic).toBe("general");
  });

  it("rejects invalid name, email and message with field errors", async () => {
    const missing = await request(app).post("/api/contact").send({});
    expect(missing.status).toBe(400);
    expect(Object.keys(missing.body.fields).sort()).toEqual(["email", "message", "name"]);

    const badEmail = await request(app).post("/api/contact").send({ ...valid, email: "not-an-email" });
    expect(badEmail.status).toBe(400);
    expect(badEmail.body.fields.email).toBeTruthy();

    const longName = await request(app).post("/api/contact").send({ ...valid, name: "x".repeat(101) });
    expect(longName.status).toBe(400);
    expect(longName.body.fields.name).toBeTruthy();

    const short = await request(app).post("/api/contact").send({ ...valid, message: "hi" });
    expect(short.status).toBe(400);
    expect(short.body.fields.message).toBeTruthy();

    const long = await request(app).post("/api/contact").send({ ...valid, message: "x".repeat(2001) });
    expect(long.status).toBe(400);

    expect(store.contact.counts().total).toBe(0);
  });

  it("silently accepts honeypot submissions without storing them", async () => {
    const res = await request(app).post("/api/contact").send({ ...valid, website: "http://spam.example" });
    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    expect(store.contact.counts().total).toBe(0);
  });

  it("rate limits to 5 submissions per 15 minutes per IP", async () => {
    for (let i = 0; i < 5; i += 1) {
      expect((await request(app).post("/api/contact").send(valid)).status).toBe(201);
    }
    const limited = await request(app).post("/api/contact").send(valid);
    expect(limited.status).toBe(429);
    expect(limited.headers["retry-after"]).toBeTruthy();
    resetContactRateLimits();
    expect((await request(app).post("/api/contact").send(valid)).status).toBe(201);
  });
});

describe("admin contact inbox", () => {
  it("requires the admin passcode", async () => {
    expect((await request(app).get("/api/admin/contact")).status).toBe(401);
    expect((await request(app).patch("/api/admin/contact/x").send({ status: "read" })).status).toBe(401);
    expect((await request(app).delete("/api/admin/contact/x")).status).toBe(401);
  });

  it("lists messages newest first with counts and status filters", async () => {
    const first = await request(app).post("/api/contact").send(valid);
    await new Promise((r) => setTimeout(r, 5));
    const second = await request(app).post("/api/contact").send({ ...valid, name: "Second" });
    const res = await request(app).get("/api/admin/contact").set(admin);
    expect(res.status).toBe(200);
    expect(res.body.messages.map((m: { id: string }) => m.id)).toEqual([second.body.id, first.body.id]);
    expect(res.body.counts).toEqual({ unread: 2, read: 0, resolved: 0, total: 2 });
    const unread = await request(app).get("/api/admin/contact?status=unread").set(admin);
    expect(unread.body.messages).toHaveLength(2);
    expect((await request(app).get("/api/admin/contact?status=bogus").set(admin)).status).toBe(400);
  });

  it("moves messages through unread → read → resolved and back", async () => {
    const created = await request(app).post("/api/contact").send(valid);
    const id = created.body.id;
    const read = await request(app).patch(`/api/admin/contact/${id}`).set(admin).send({ status: "read" });
    expect(read.status).toBe(200);
    expect(read.body.message.status).toBe("read");
    expect(read.body.message.readAt).toBeTruthy();

    const resolved = await request(app).patch(`/api/admin/contact/${id}`).set(admin).send({ status: "resolved" });
    expect(resolved.body.message.status).toBe("resolved");
    expect(resolved.body.counts).toEqual({ unread: 0, read: 0, resolved: 1, total: 1 });

    const unread = await request(app).patch(`/api/admin/contact/${id}`).set(admin).send({ status: "unread" });
    expect(unread.body.message.status).toBe("unread");
    expect(unread.body.message.readAt).toBeNull();

    const direct = await request(app).post("/api/contact").send(valid);
    const skip = await request(app).patch(`/api/admin/contact/${direct.body.id}`).set(admin).send({ status: "resolved" });
    expect(skip.body.message.readAt).toBeTruthy();
  });

  it("rejects bad status values and unknown ids", async () => {
    const created = await request(app).post("/api/contact").send(valid);
    expect((await request(app).patch(`/api/admin/contact/${created.body.id}`).set(admin).send({ status: "spam" })).status).toBe(400);
    expect((await request(app).patch("/api/admin/contact/nope").set(admin).send({ status: "read" })).status).toBe(404);
    expect((await request(app).delete("/api/admin/contact/nope").set(admin)).status).toBe(404);
  });

  it("deletes messages", async () => {
    const created = await request(app).post("/api/contact").send(valid);
    const del = await request(app).delete(`/api/admin/contact/${created.body.id}`).set(admin);
    expect(del.status).toBe(200);
    expect(del.body.counts.total).toBe(0);
    expect(store.contact.get(created.body.id)).toBeNull();
  });
});
