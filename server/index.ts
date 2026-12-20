import fs from "node:fs";
import path from "node:path";
import { loadAdminPasscode } from "./admin";
import { createApp } from "./app";
import { openDatabase } from "./db";
import { createStore } from "./store";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "0.0.0.0";
const dataDir = path.resolve(process.env.DATA_DIR ?? path.join(process.cwd(), "data"));
// DB_PATH wins (e.g. a Railway volume mount like /app/data/swingmap.db); otherwise DATA_DIR/swingmap.db.
const dbFile = process.env.DB_PATH?.trim() ? path.resolve(process.env.DB_PATH.trim()) : path.join(dataDir, "swingmap.db");

function resolveStaticDir(): string | null {
  const candidates = [
    process.env.STATIC_DIR,
    path.resolve(import.meta.dirname, "../client"),
    path.resolve(process.cwd(), "dist/client"),
  ].filter(Boolean) as string[];
  return candidates.find((dir) => fs.existsSync(path.join(dir, "index.html"))) ?? null;
}

const db = openDatabase(dbFile);
const staticDir = process.env.NODE_ENV === "production" || process.env.STATIC_DIR ? resolveStaticDir() : null;
const adminPasscode = loadAdminPasscode();
const app = createApp({ store: createStore(db), staticDir, adminPasscode });

const server = app.listen(port, host, () => {
  console.log(`SwingDanceSpot listening on http://localhost:${port}`);
  console.log(`  database: ${dbFile}`);
  console.log(`  static:   ${staticDir ?? "(not served — use the Vite dev server)"}`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
