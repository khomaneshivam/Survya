import { parentPort, workerData } from "node:worker_threads";
import mysql from "mysql2/promise";

const { sab, dbConfig } = workerData;
const status = new Int32Array(sab, 0, 2);
const dataView = new Uint8Array(sab, 8);
const encoder = new TextEncoder();

let pool;
let activeTxConn = null;
let txDepth = 0;

async function releaseTxConnIfNeeded() {
  if (activeTxConn) {
    try { activeTxConn.release(); } catch (_) {}
  }
  activeTxConn = null;
  txDepth = 0;
}

async function init() {
  if (pool) return pool;
  const host = dbConfig.host || "localhost";
  const port = dbConfig.port || 3306;
  const user = dbConfig.user || "root";
  const password = dbConfig.password || "";
  const database = dbConfig.database || "whatsapp_bulk_db";

  try {
    const initConn = await mysql.createConnection({
      host,
      port,
      user,
      password
    });
    await initConn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`);
    await initConn.end();
  } catch (_) {
    // Proceed if user lacks global CREATE DATABASE privilege or DB already exists
  }

  pool = mysql.createPool({
    host,
    port,
    user,
    password,
    database,
    waitForConnections: true,
    connectionLimit: 15,
    multipleStatements: true,
    timezone: "+00:00",
    dateStrings: true
  });
  parentPort.postMessage({ type: "ready" });
  return pool;
}

const poolPromise = init().catch((err) => {
  parentPort.postMessage({ type: "error", error: err.message });
  throw err;
});

parentPort.on("message", async (task) => {
  try {
    await poolPromise;
    let sql = task.sql;
    const params = task.params || [];

    const pragmaMatch = sql.match(/PRAGMA\s+table_info\(['"]?(\w+)['"]?\)/i);
    if (pragmaMatch) {
      const tableName = pragmaMatch[1];
      const [cols] = await pool.query(`SHOW COLUMNS FROM \`${tableName}\``);
      const tableInfo = cols.map((c) => ({
        name: c.Field,
        type: c.Type,
        notnull: c.Null === "NO" ? 1 : 0,
        dflt_value: c.Default,
        pk: c.Key === "PRI" ? 1 : 0
      }));
      const encoded = encoder.encode(JSON.stringify(tableInfo));
      dataView.set(encoded);
      status[1] = encoded.length;
      status[0] = 1;
      Atomics.notify(status, 0, 1);
      return;
    }

    if (/BEGIN\s+(IMMEDIATE\s+)?TRANSACTION/i.test(sql)) {
      sql = sql.replace(/BEGIN\s+(IMMEDIATE\s+)?TRANSACTION/gi, "START TRANSACTION");
    }
    if (/BEGIN\s+IMMEDIATE/i.test(sql)) {
      sql = sql.replace(/BEGIN\s+IMMEDIATE/gi, "START TRANSACTION");
    }
    if (sql.includes("INSERT OR IGNORE")) {
      sql = sql.replace(/INSERT\s+OR\s+IGNORE\s+INTO/gi, "INSERT IGNORE INTO");
    }
    if (sql.includes("INSERT OR REPLACE")) {
      sql = sql.replace(/INSERT\s+OR\s+REPLACE\s+INTO/gi, "REPLACE INTO");
    }
    if (sql.includes("ON CONFLICT")) {
      sql = sql.replace(/ON\s+CONFLICT\s*\([^)]*\)\s*DO\s+UPDATE\s+SET/gi, "ON DUPLICATE KEY UPDATE");
      sql = sql.replace(/\bexcluded\.([a-zA-Z0-9_]+)/gi, "VALUES($1)");
    }
    if (sql.includes("AUTOINCREMENT")) {
      sql = sql.replace(/\bAUTOINCREMENT\b/gi, "AUTO_INCREMENT");
    }
    if (sql.includes("CREATE INDEX IF NOT EXISTS")) {
      sql = sql.replace(/CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS/gi, "CREATE INDEX");
    }
    sql = sql.replace(/\bTEXT(\s+NOT\s+NULL)?\s+DEFAULT\b/gi, "VARCHAR(255)$1 DEFAULT");
    sql = sql.replace(/\bTEXT\s+PRIMARY\s+KEY\b/gi, "VARCHAR(255) PRIMARY KEY");
    if (sql.includes("date(?, '-1 day')")) {
      sql = sql.replace(/date\(\?,\s*'-1 day'\)/gi, "DATE_SUB(?, INTERVAL 1 DAY)");
    }
    if (sql.includes("datetime('now', '-24 hours')")) {
      sql = sql.replace(/datetime\('now',\s*'-24 hours'\)/gi, "DATE_SUB(NOW(), INTERVAL 24 HOUR)");
    }
    if (sql.includes("datetime('now'")) {
      sql = sql.replace(/datetime\('now'\)/gi, "NOW()");
    }
    sql = sql.replace(/\bdatetime\(\s*([a-zA-Z0-9_]+)\s*\)/gi, "$1");
    sql = sql.replace(/\bMAX\s*\(\s*([^,()]+)\s*,\s*([^,()]+)\s*\)/gi, "GREATEST($1, $2)");
    sql = sql.replace(/\bMIN\s*\(\s*([^,()]+)\s*,\s*([^,()]+)\s*\)/gi, "LEAST($1, $2)");
    sql = sql.replace(/\s+COLLATE\s+NOCASE\b/gi, "");

    sql = sql.replace(/\bas\s+read\b/gi, "as `read`");
    sql = sql.replace(/\bWHERE\s+key\b/gi, "WHERE `key`");
    sql = sql.replace(/\bSELECT\s+key\b/gi, "SELECT `key`");
    sql = sql.replace(/\bkey\s*=/gi, "`key` =");
    sql = sql.replace(/\(key,/gi, "(`key`,");
    sql = sql.replace(/, key\)/gi, ", `key`)");
    sql = sql.replace(/, key,/gi, ", `key`,");
    sql = sql.replace(/\bsettings\s*\(\s*key\b/gi, "settings (`key`");

    const sanitizedParams = params.map((p) => {
      if (typeof p === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(p)) {
        const d = new Date(p);
        if (!Number.isNaN(d.getTime())) {
          return d.toISOString().slice(0, 19).replace("T", " ");
        }
      }
      return p === undefined ? null : p;
    });

    const trimmedUpper = sql.trim().replace(/;+$/, "").toUpperCase();
    const isStartTx = /^START\s+TRANSACTION$/i.test(trimmedUpper) || /^BEGIN(\s+WORK)?$/i.test(trimmedUpper);
    const isCommitTx = /^COMMIT(\s+WORK)?$/i.test(trimmedUpper);
    const isRollbackTx = /^ROLLBACK(\s+WORK)?$/i.test(trimmedUpper);

    if (isStartTx || isCommitTx || isRollbackTx) {
      const txResult = { changes: 0, lastInsertRowid: 0 };
      if (isStartTx) {
        if (!activeTxConn) {
          activeTxConn = await pool.getConnection();
          txDepth = 1;
          await activeTxConn.query("START TRANSACTION");
        } else {
          txDepth += 1;
          await activeTxConn.query(`SAVEPOINT sp_${txDepth}`);
        }
      } else if (isCommitTx) {
        if (activeTxConn) {
          if (txDepth > 1) {
            await activeTxConn.query(`RELEASE SAVEPOINT sp_${txDepth}`);
            txDepth -= 1;
          } else {
            try {
              await activeTxConn.query("COMMIT");
            } finally {
              await releaseTxConnIfNeeded();
            }
          }
        }
      } else if (isRollbackTx) {
        if (activeTxConn) {
          if (txDepth > 1) {
            await activeTxConn.query(`ROLLBACK TO SAVEPOINT sp_${txDepth}`);
            txDepth -= 1;
          } else {
            try {
              await activeTxConn.query("ROLLBACK");
            } finally {
              await releaseTxConnIfNeeded();
            }
          }
        }
      }

      const payload = task.type === "exec" ? { ok: true } : (task.mode === "run" ? txResult : []);
      const encoded = encoder.encode(JSON.stringify(payload));
      dataView.set(encoded);
      status[1] = encoded.length;
      status[0] = 1;
    } else if (task.type === "exec") {
      const executor = activeTxConn || pool;
      try {
        await executor.query(sql);
      } catch (execErr) {
        if (execErr.code !== "ER_DUP_KEYNAME" && execErr.errno !== 1061) {
          throw execErr;
        }
      }
      const encoded = encoder.encode(JSON.stringify({ ok: true }));
      dataView.set(encoded);
      status[1] = encoded.length;
      status[0] = 1;
    } else {
      const executor = activeTxConn || pool;
      const [rows] = await executor.query(sql, sanitizedParams);

      const payload = task.mode === "run"
        ? { changes: rows?.affectedRows || 0, lastInsertRowid: rows?.insertId || 0 }
        : (Array.isArray(rows) ? rows : (rows ? [rows] : []));

      const encoded = encoder.encode(JSON.stringify(payload));
      dataView.set(encoded);
      status[1] = encoded.length;
      status[0] = 1;
    }
  } catch (err) {
    const encoded = encoder.encode(JSON.stringify({ error: err.message, sql: task.sql }));
    dataView.set(encoded);
    status[1] = encoded.length;
    status[0] = 2;
  } finally {
    Atomics.notify(status, 0, 1);
  }
});
