import { config } from "../config/env.js";
import { createMysqlDatabase } from "./mysqlAdapter.js";
import { initSchema } from "./schema.js";
import { encrypt, decrypt } from "../utils/cryptoUtil.js";

const SENSITIVE_SETTING_KEYS = new Set([
  "WHATSAPP_API_TOKEN",
  "META_APP_SECRET",
  "GEMINI_API_KEY",
  "OPENAI_API_KEY",
  "GOOGLE_MAPS_API_KEY"
]);

const INITIAL_NODE_ENV = process.env.NODE_ENV;
let realDb = null;
let mockHooks = null;

function ensureRealDb() {
  if (!realDb) {
    realDb = createMysqlDatabase({
      host: config.DB_HOST,
      port: config.DB_PORT,
      user: config.DB_USER,
      password: config.DB_PASSWORD,
      database: config.DB_NAME
    });
  }
  return realDb;
}

function getActiveDb() {
  return mockHooks?.db || ensureRealDb();
}

/**
 * Live delegating proxy so static ESM imports of `{ db }` automatically see
 * either the live MySQL adapter or the test-injected offline mock DB.
 */
export const db = new Proxy({}, {
  get(_target, prop) {
    const active = getActiveDb();
    const value = Reflect.get(active, prop);
    return typeof value === "function" ? value.bind(active) : value;
  },
  set(_target, prop, value) {
    const active = getActiveDb();
    return Reflect.set(active, prop, value);
  }
});

export function getDb() {
  return getActiveDb();
}

export function initializeDatabase() {
  if (typeof mockHooks?.initializeDatabase === "function") {
    return mockHooks.initializeDatabase();
  }
  return initSchema(getActiveDb(), config);
}

export function getSetting(key) {
  if (typeof mockHooks?.getSetting === "function") {
    return mockHooks.getSetting(key);
  }
  const row = getActiveDb().prepare("SELECT value FROM settings WHERE `key` = ?").get(key);
  if (!row || row.value === null || row.value === undefined) return null;
  return decrypt(row.value);
}

export function setSetting(key, value) {
  if (typeof mockHooks?.setSetting === "function") {
    return mockHooks.setSetting(key, value);
  }
  if (value === null || value === undefined) {
    getActiveDb().prepare("DELETE FROM settings WHERE `key` = ?").run(key);
    return;
  }
  let valToStore = String(value);
  if (SENSITIVE_SETTING_KEYS.has(key)) {
    valToStore = encrypt(valToStore);
  }
  getActiveDb().prepare("INSERT OR REPLACE INTO settings (`key`, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)").run(key, valToStore);
}

export function getAllSettings() {
  if (typeof mockHooks?.getAllSettings === "function") {
    return mockHooks.getAllSettings();
  }
  const rows = getActiveDb().prepare("SELECT `key`, value FROM settings").all();
  const result = {};
  for (const r of rows) {
    result[r.key] = decrypt(r.value);
  }
  return result;
}

/**
 * Test-only hook allowing unit/integration tests to inject an in-memory mock DB in native ESM.
 */
export function __setMockDatabase(overrides = {}) {
  if (INITIAL_NODE_ENV !== "test" && process.env.NODE_ENV !== "test") {
    throw new Error("__setMockDatabase can only be called when NODE_ENV=test");
  }
  mockHooks = overrides ? { ...overrides } : null;
}

export function __resetDatabase() {
  mockHooks = null;
}

// Auto-initialize outside test mode so runtime & CLI startup initialize schema immediately;
// in NODE_ENV=test, tests initialize or inject mocks cleanly before executing queries.
if (process.env.NODE_ENV !== "test" && process.env.SKIP_AUTO_DB_INIT !== "true") {
  initializeDatabase();
}

export default {
  db,
  getDb,
  initializeDatabase,
  getSetting,
  setSetting,
  getAllSettings,
  __setMockDatabase,
  __resetDatabase
};
