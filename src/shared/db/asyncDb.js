import mysql from "mysql2/promise";
import { config } from "../config/env.js";

const INITIAL_NODE_ENV = process.env.NODE_ENV;
let pool = null;
let mockPoolProvider = null;

/**
 * Returns a shared async connection pool for transactional queue & module operations.
 * Pure UTC (+00:00) ensures zero shift between IST and UTC MySQL DATETIME.
 */
export function getAsyncPool() {
  if (typeof mockPoolProvider === "function") {
    return mockPoolProvider();
  }
  if (!pool) {
    pool = mysql.createPool({
      host: config.DB_HOST || "localhost",
      port: config.DB_PORT || 3306,
      user: config.DB_USER || "root",
      password: config.DB_PASSWORD || "",
      database: config.DB_NAME,
      waitForConnections: true,
      connectionLimit: 12,
      queueLimit: 0,
      multipleStatements: true,
      timezone: "+00:00",
      dateStrings: true
    });
  }
  return pool;
}

/**
 * Execute an async callback inside a single MySQL transaction (ACID).
 */
export async function withTransaction(workFn) {
  const activePool = getAsyncPool();
  if (!activePool || typeof activePool.getConnection !== "function") {
    return workFn(null);
  }
  const conn = await activePool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await workFn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch (_) {}
    throw err;
  } finally {
    conn.release();
  }
}

/**
 * Gracefully close the connection pool during shutdown.
 */
export async function closeAsyncPool() {
  if (pool) {
    try {
      await pool.end();
    } catch (_) {}
    pool = null;
  }
}

/**
 * Test-only hook allowing ESM offline suites to stub getAsyncPool() without require.cache.
 */
export function __setMockAsyncPool(providerFn = null) {
  if (INITIAL_NODE_ENV !== "test" && process.env.NODE_ENV !== "test") {
    throw new Error("__setMockAsyncPool can only be used in NODE_ENV=test");
  }
  mockPoolProvider = providerFn;
}

export default {
  getAsyncPool,
  withTransaction,
  closeAsyncPool,
  __setMockAsyncPool
};
