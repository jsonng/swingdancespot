import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openDatabase } from "../server/db";
import { createStore } from "../server/store";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingmap-admin-auth-"));
const PASS = "test-passcode-456";
let n = 0;

function makeApp(opts: { requireAdminPasscode?: boolean } = {}) {
  const db = openDatabase(path.join(tmp, `auth-${n++}.db`));
  return createApp({ store: createStore(db), adminPasscode: PASS, ...opts });
}

const savedEnv = process.env.REQUIRE_ADMIN_PASSCODE;
afterEach(() => {
  if (savedEnv === undefined) delete process.env.REQUIRE_ADMIN_PASSCODE;
  else process.env.REQUIRE_ADMIN_PASSCODE = savedEnv;
});
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("passwordless admin (default)", () => {
  it("allows /api/admin/* without any passcode header", async () => {
    delete process.env.REQUIRE_ADMIN_PASSCODE;
    const app = makeApp();
    await request(app).get("/api/admin/submissions").expect(200);
    await request(app).get("/api/admin/reports").expect(200);
    await request(app).get("/api/admin/contact").expect(200);
    await request(app).get("/api/admin/scrape/last").expect(200);
  });

  it("reports authenticated with passcodeRequired false from status/auth", async () => {
    delete process.env.REQUIRE_ADMIN_PASSCODE;
    const app = makeApp();
    for (const route of ["/api/admin/status", "/api/admin/auth"]) {
      const res = await request(app).get(route).expect(200);
      expect(res.body).toMatchObject({ ok: true, passcodeRequired: false });
      expect(JSON.stringify(res.body)).not.toContain(PASS);
    }
  });

  it("treats REQUIRE_ADMIN_PASSCODE values other than true as passwordless", async () => {
    process.env.REQUIRE_ADMIN_PASSCODE = "false";
    await request(makeApp()).get("/api/admin/submissions").expect(200);
  });
});

describe("passcode gate re-enabled", () => {
  it("enforces the passcode when requireAdminPasscode: true", async () => {
    const app = makeApp({ requireAdminPasscode: true });
    await request(app).get("/api/admin/submissions").expect(401);
    await request(app).get("/api/admin/contact").expect(401);
    await request(app).get("/api/admin/submissions").set("X-Admin-Passcode", PASS).expect(200);
    const status = await request(app).get("/api/admin/status").expect(200);
    expect(status.body).toMatchObject({ ok: false, passcodeRequired: true });
    const ok = await request(app).get("/api/admin/status").set("X-Admin-Passcode", PASS).expect(200);
    expect(ok.body).toMatchObject({ ok: true, passcodeRequired: true });
  });

  it("enforces the passcode when REQUIRE_ADMIN_PASSCODE=true", async () => {
    process.env.REQUIRE_ADMIN_PASSCODE = "true";
    const app = makeApp();
    await request(app).get("/api/admin/submissions").expect(401);
    await request(app).get("/api/admin/submissions").set("Authorization", `Bearer ${PASS}`).expect(200);
  });
});
