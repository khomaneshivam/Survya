const path = require("path");

/**
 * Clean, deterministic offline In-Memory MySQL Simulator for E-Commerce ERP tests.
 * Supports multi-table JOINs, WHERE conditions, aggregates, GROUP BY, ORDER BY, LIMIT/OFFSET,
 * ON DUPLICATE KEY UPDATE, and FOR UPDATE lock compatibility without any live DB connection.
 */
function createEcomTestEnvironment() {
  const ROOT = path.resolve(__dirname, "../..");

  const tables = {
    tenants: [
      { id: 1, name: "KonkanTrip Hospitality", slug: "konkantrip", plan_code: "GROWTH", primary_domain: "HOSPITALITY", allowed_domains_json: JSON.stringify(["HOSPITALITY"]), subscription_status: "ACTIVE", delete_status: 0, is_sandbox: 1 },
      { id: 2, name: "Verdant Living D2C", slug: "verdant-living", plan_code: "STARTER", primary_domain: "RETAIL_ECOM", allowed_domains_json: JSON.stringify(["RETAIL_ECOM"]), subscription_status: "ACTIVE", delete_status: 0, is_sandbox: 1 }
    ],
    tenant_user_memberships: [],
    business_type_capabilities: [],
    tenant_module_entitlements: [],
    business_entities: [
      { id: 10, tenant_id: 1, domain: "HOSPITALITY", name: "KonkanTrip Resort", slug: "konkantrip-resort", phone_e164: "919307382030", city: "Alibaug", state: "Maharashtra", currency: "INR", status: "ACTIVE", active_status: 1, delete_status: 0 },
      { id: 20, tenant_id: 2, domain: "RETAIL_ECOM", name: "Verdant Living Co.", legal_name: "Verdant Living Retail Pvt Ltd", slug: "verdant-living-co", phone_e164: "919820001122", city: "Mumbai", state: "Maharashtra", tax_identifier: "27AABCV1234F1Z5", currency: "INR", status: "ACTIVE", active_status: 1, delete_status: 0 }
    ],
    ecom_stores: [],
    ecom_attribute_definitions: [],
    ecom_warehouses: [],
    ecom_stock_locations: [],
    catalog_categories: [],
    catalog_items: [],
    catalog_item_media: [],
    master_categories: [],
    master_units: [],
    master_tax_slabs: [],
    master_payment_modes: [
      { id: 1, tenant_id: 2, mode_code: "RAZORPAY", name: "Online UPI / Card", is_online: 1, deposit_type: "FULL", deposit_value: 100, active_status: 1, delete_status: 0, sort_order: 1 },
      { id: 2, tenant_id: 2, mode_code: "CASH_ON_DELIVERY", name: "Cash on Delivery", is_online: 0, deposit_type: "PAY_LATER", deposit_value: 0, active_status: 1, delete_status: 0, sort_order: 2 }
    ],
    ecom_product_variants: [],
    ecom_inventory_balances: [],
    ecom_inventory_movements: [],
    catalog_inventory_holds: [],
    catalog_pricing_rules: [],
    ecom_suppliers: [],
    ecom_purchase_orders: [],
    ecom_purchase_order_items: [],
    ecom_goods_receipts: [],
    ecom_goods_receipt_items: [],
    ecom_purchase_invoices: [],
    ecom_supplier_payments: [],
    ecom_purchase_returns: [],
    ecom_carts: [],
    ecom_cart_items: [],
    ecom_promotions: [],
    ecom_coupon_redemptions: [],
    universal_transactions: [],
    universal_transaction_items: [],
    ecom_payment_attempts: [],
    ecom_shipments: [],
    ecom_shipment_items: [],
    ecom_returns: [],
    ecom_return_items: [],
    ecom_refunds: [],
    ecom_sales_invoices: [],
    ecom_credit_notes: [],
    ecom_expenses: [],
    ecom_store_events: [],
    contacts: [],
    merchant_payment_configs: [],
    inapp_experiences: [],
    conversation_flows: [],
    conversation_flow_versions: [],
    workflow_triggers: [],
    workflow_executions: [],
    workflow_node_runs: [],
    audit_logs: [],
    team_members: [],
    users: []
  };

  const uniqueKeys = {
    business_type_capabilities: ["domain_code"],
    tenant_module_entitlements: ["tenant_id", "module_code"],
    ecom_stores: ["store_slug"],
    ecom_attribute_definitions: ["store_id", "code"],
    ecom_product_variants: ["tenant_id", "store_id", "sku"],
    ecom_warehouses: ["store_id", "code"],
    ecom_stock_locations: ["warehouse_id", "bin_code"],
    ecom_inventory_balances: ["tenant_id", "variant_id", "warehouse_id", "stock_location_id"],
    ecom_cart_items: ["cart_id", "variant_id"],
    ecom_sales_invoices: ["transaction_id"],
    tenant_user_memberships: ["user_id", "tenant_id"]
  };

  let autoSeq = 100;
  function nowIsoSql() {
    return new Date().toISOString().slice(0, 19).replace("T", " ");
  }

  function splitTopLevel(str, sep = ",") {
    const parts = [];
    let cur = "";
    let depth = 0;
    let inQ = false;
    let qChar = "";
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inQ) {
        cur += ch;
        if (ch === qChar && str[i - 1] !== "\\") inQ = false;
      } else if (ch === "'" || ch === '"') {
        inQ = true;
        qChar = ch;
        cur += ch;
      } else if (ch === "(") {
        depth++;
        cur += ch;
      } else if (ch === ")") {
        depth = Math.max(0, depth - 1);
        cur += ch;
      } else if (ch === sep && depth === 0) {
        parts.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) parts.push(cur.trim());
    return parts;
  }

  function evalExpr(expr, row, ctxParams, joinedLookup = null) {
    const e = expr.trim();
    if (e === "?") return ctxParams.shift();
    if (/^NULL$/i.test(e)) return null;
    if (/^(UTC_TIMESTAMP|CURRENT_TIMESTAMP)(\(\))?$/i.test(e)) return nowIsoSql();
    if (/^'.*'$/.test(e)) return e.slice(1, -1).replace(/\\'/g, "'");
    if (/^-?\d+(\.\d+)?$/.test(e)) return Number(e);

    const valuesMatch = e.match(/^VALUES\(([^)]+)\)$/i);
    if (valuesMatch && row) return row[valuesMatch[1].trim()];

    const caseMatch = e.match(/^CASE\s+WHEN\s+(.+?)\s+THEN\s+(.+?)\s+ELSE\s+(.+?)\s+END$/is);
    if (caseMatch) {
      const cParams = ctxParams.splice(0, countPlaceholders(caseMatch[1]));
      const tParams = ctxParams.splice(0, countPlaceholders(caseMatch[2]));
      const eParams = ctxParams.splice(0, countPlaceholders(caseMatch[3]));
      const condOk = evalCondition(caseMatch[1], row, cParams);
      return condOk ? evalExpr(caseMatch[2], row, tParams) : evalExpr(caseMatch[3], row, eParams);
    }

    const funcMatch = e.match(/^([A-Z_]+)\((.+)\)$/i);
    if (funcMatch) {
      const fn = funcMatch[1].toUpperCase();
      const argsRaw = splitTopLevel(funcMatch[2], ",");
      if (fn === "COALESCE") {
        const evaluatedArgs = argsRaw.map((arg) => {
          const subP = ctxParams.splice(0, countPlaceholders(arg));
          return evalExpr(arg, row, subP);
        });
        for (const val of evaluatedArgs) {
          if (val !== null && val !== undefined) return val;
        }
        return null;
      }
      if (fn === "UPPER") return String(evalExpr(argsRaw[0], row, ctxParams) ?? "").toUpperCase();
      if (fn === "LOWER") return String(evalExpr(argsRaw[0], row, ctxParams) ?? "").toLowerCase();
      if (fn === "ABS") return Math.abs(Number(evalExpr(argsRaw[0], row, ctxParams) || 0));
      if (fn === "DATE") return String(evalExpr(argsRaw[0], row, ctxParams) || "").slice(0, 10);
      if (fn === "GREATEST") {
        const vals = argsRaw.map((a) => Number(evalExpr(a, row, ctxParams) || 0));
        return Math.max(...vals);
      }
      if (fn === "ROUND") {
        const num = Number(evalExpr(argsRaw[0], row, ctxParams) || 0);
        const dp = argsRaw[1] ? Number(evalExpr(argsRaw[1], row, ctxParams) || 0) : 0;
        const m = Math.pow(10, dp);
        return Math.round(num * m) / m;
      }
    }

    // Binary + or - inside SET expressions like `on_hand_qty = on_hand_qty + ?`
    const arith = e.match(/^([a-zA-Z0-9_.]+)\s*([+\-])\s*(.+)$/);
    if (arith) {
      const left = Number(getColValue(arith[1], row, joinedLookup) || 0);
      const right = Number(evalExpr(arith[3], row, ctxParams) || 0);
      return arith[2] === "+" ? left + right : left - right;
    }

    return getColValue(e, row, joinedLookup);
  }

  function getColValue(colRef, row) {
    if (!row) return undefined;
    const clean = colRef.replace(/`/g, "").trim();
    if (Object.prototype.hasOwnProperty.call(row, clean)) return row[clean];
    const dot = clean.indexOf(".");
    if (dot > 0) {
      const bare = clean.slice(dot + 1);
      if (Object.prototype.hasOwnProperty.call(row, clean)) return row[clean];
      if (Object.prototype.hasOwnProperty.call(row, bare)) return row[bare];
    }
    return undefined;
  }

  function splitLogical(str, opWord) {
    const out = [];
    let cur = "";
    let depth = 0;
    let inQ = false;
    let qCh = "";
    const regex = new RegExp(`^\\s+${opWord}\\s+`, "i");
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inQ) {
        cur += ch;
        if (ch === qCh && str[i - 1] !== "\\") inQ = false;
        continue;
      }
      if (ch === "'" || ch === '"') {
        inQ = true;
        qCh = ch;
        cur += ch;
        continue;
      }
      if (ch === "(") depth++;
      else if (ch === ")") depth = Math.max(0, depth - 1);
      if (depth === 0) {
        const rest = str.slice(i);
        const m = rest.match(regex);
        if (m) {
          out.push(cur.trim());
          cur = "";
          i += m[0].length - 1;
          continue;
        }
      }
      cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function countPlaceholders(str) {
    let cnt = 0;
    let inQ = false;
    let qCh = "";
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (inQ) {
        if (ch === qCh && str[i - 1] !== "\\") inQ = false;
      } else if (ch === "'" || ch === '"') {
        inQ = true;
        qCh = ch;
      } else if (ch === "?") cnt++;
    }
    return cnt;
  }

  function evalCondition(condStr, row, paramsQueue) {
    let s = condStr.trim();
    while (s.startsWith("(") && s.endsWith(")")) {
      let d = 0;
      let wrapsAll = true;
      for (let i = 0; i < s.length - 1; i++) {
        if (s[i] === "(") d++;
        else if (s[i] === ")") d--;
        if (d === 0) { wrapsAll = false; break; }
      }
      if (wrapsAll) s = s.slice(1, -1).trim();
      else break;
    }

    const orParts = splitLogical(s, "OR");
    if (orParts.length > 1) {
      let matched = false;
      for (const p of orParts) {
        const need = countPlaceholders(p);
        const subParams = paramsQueue.splice(0, need);
        if (!matched && evalCondition(p, row, subParams)) matched = true;
      }
      return matched;
    }

    const andParts = splitLogical(s, "AND");
    if (andParts.length > 1) {
      let ok = true;
      for (const p of andParts) {
        const need = countPlaceholders(p);
        const subParams = paramsQueue.splice(0, need);
        if (ok && !evalCondition(p, row, subParams)) ok = false;
      }
      return ok;
    }

    // Subquery scalar placeholder skip
    if (/^\(SELECT\s+/i.test(s)) return true;

    const isNullMatch = s.match(/^(.+?)\s+IS\s+(NOT\s+)?NULL$/i);
    if (isNullMatch) {
      const val = evalExpr(isNullMatch[1], row, paramsQueue);
      return isNullMatch[2] ? val !== null && val !== undefined : (val === null || val === undefined);
    }

    const inMatch = s.match(/^(.+?)\s+(NOT\s+)?IN\s*\((.+)\)$/is);
    if (inMatch) {
      const lhs = evalExpr(inMatch[1], row, paramsQueue);
      const rhsItems = splitTopLevel(inMatch[3], ",").map((x) => evalExpr(x, row, paramsQueue));
      const found = rhsItems.some((v) => String(v) === String(lhs));
      return inMatch[2] ? !found : found;
    }

    const likeMatch = s.match(/^(.+?)\s+LIKE\s+(.+)$/i);
    if (likeMatch) {
      const lhs = String(evalExpr(likeMatch[1], row, paramsQueue) ?? "").toLowerCase();
      const pat = String(evalExpr(likeMatch[2], row, paramsQueue) ?? "").toLowerCase().replace(/^%|%$/g, "");
      return lhs.includes(pat);
    }

    const cmpMatch = s.match(/^(.+?)\s*(=|!=|<>|>=|<=|>|<)\s*(.+)$/);
    if (cmpMatch) {
      const lhs = evalExpr(cmpMatch[1], row, paramsQueue);
      const rhs = evalExpr(cmpMatch[3], row, paramsQueue);
      const op = cmpMatch[2];
      const bothNum = lhs !== null && lhs !== "" && rhs !== null && rhs !== "" && !isNaN(Number(lhs)) && !isNaN(Number(rhs));
      if (op === "=") return lhs == rhs;
      if (op === "!=" || op === "<>") return lhs != rhs;
      if (op === ">=") return bothNum ? Number(lhs) >= Number(rhs) : String(lhs ?? "") >= String(rhs ?? "");
      if (op === "<=") return bothNum ? Number(lhs) <= Number(rhs) : String(lhs ?? "") <= String(rhs ?? "");
      if (op === ">") return bothNum ? Number(lhs) > Number(rhs) : String(lhs ?? "") > String(rhs ?? "");
      if (op === "<") return bothNum ? Number(lhs) < Number(rhs) : String(lhs ?? "") < String(rhs ?? "");
    }
    return true;
  }

  function executeSelect(sql, params) {
    const clean = sql
      .replace(/\bFOR UPDATE\b/gi, "")
      .replace(/\(SELECT\s+COUNT\(\*\)\s+FROM\s+ecom_cart_items\s+[^)]+\)/gi, "__CART_ITEM_COUNT__")
      .replace(/\s+/g, " ")
      .trim();
    const pQueue = [...params];

    // Special handling for correlated `(SELECT COUNT(*) FROM ...)` in findAbandonedCarts
    let processedSelectSql = clean;
    const mFrom = processedSelectSql.match(/^SELECT\s+(.+?)\s+FROM\s+([^\s]+)(?:\s+(?:AS\s+)?([a-zA-Z0-9_]+))?(.*)$/is);
    if (!mFrom) return [];

    const projStr = mFrom[1];
    const baseTableName = mFrom[2].replace(/`/g, "");
    const baseAlias = mFrom[3] && !/^(LEFT|INNER|JOIN|WHERE|GROUP|ORDER|LIMIT)$/i.test(mFrom[3]) ? mFrom[3] : baseTableName;
    let tail = (mFrom[3] && baseAlias === baseTableName ? `${mFrom[3]} ` : "") + (mFrom[4] || "");

    const baseRows = (tables[baseTableName] || []).map((r) => {
      const prefixed = { ...r };
      for (const [k, v] of Object.entries(r)) prefixed[`${baseAlias}.${k}`] = v;
      return prefixed;
    });

    // Extract JOINs sequentially
    let workingRows = baseRows;
    while (true) {
      const jm = tail.match(/^\s*(LEFT\s+|INNER\s+)?JOIN\s+([^\s]+)(?:\s+(?:AS\s+)?([a-zA-Z0-9_]+))?\s+ON\s+(.+?)(?=\s+(?:LEFT\s+JOIN|INNER\s+JOIN|JOIN|WHERE|GROUP\s+BY|ORDER\s+BY|LIMIT|$))/is);
      if (!jm) break;
      const isLeft = !jm[1] || /LEFT/i.test(jm[1]);
      const jTable = jm[2].replace(/`/g, "");
      const jAlias = jm[3] || jTable;
      const onClause = jm[4].trim();
      const jData = tables[jTable] || [];

      const nextRows = [];
      for (const leftRow of workingRows) {
        let matchedAny = false;
        for (const jr of jData) {
          const candidate = { ...leftRow };
          for (const [k, v] of Object.entries(jr)) {
            candidate[`${jAlias}.${k}`] = v;
            if (candidate[k] === undefined) candidate[k] = v;
          }
          const subQ = [...pQueue.slice(0, countPlaceholders(onClause))];
          if (evalCondition(onClause, candidate, subQ)) {
            nextRows.push(candidate);
            matchedAny = true;
          }
        }
        if (!matchedAny && isLeft) nextRows.push({ ...leftRow });
      }
      pQueue.splice(0, countPlaceholders(onClause));
      workingRows = nextRows;
      tail = tail.slice(jm[0].length);
    }

    // WHERE clause
    const whereM = tail.match(/^\s*WHERE\s+(.+?)(?=\s+(?:GROUP\s+BY|ORDER\s+BY|LIMIT|$))/is);
    if (whereM) {
      const wClause = whereM[1].trim();
      const need = countPlaceholders(wClause);
      const wParams = pQueue.splice(0, need);
      workingRows = workingRows.filter((row) => evalCondition(wClause, row, [...wParams]));
      tail = tail.slice(whereM[0].length);
    }

    // GROUP BY
    const grpM = tail.match(/^\s*GROUP\s+BY\s+(.+?)(?=\s+(?:ORDER\s+BY|LIMIT|$))/is);
    let groups = null;
    if (grpM) {
      const grpCols = splitTopLevel(grpM[1], ",");
      const map = new Map();
      for (const r of workingRows) {
        const key = grpCols.map((c) => getColValue(c, r)).join("||");
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(r);
      }
      groups = Array.from(map.values());
      tail = tail.slice(grpM[0].length);
    }

    const isAggregateProj = /\b(COUNT|SUM)\s*\(/i.test(projStr) && !projStr.includes("item_count");
    let projected = [];
    if (groups || isAggregateProj) {
      const buckets = groups || [workingRows];
      for (const grp of buckets) {
        if (grp.length === 0 && !isAggregateProj) continue;
        const outRow = grp[0] ? { ...grp[0] } : {};
        for (const exprRaw of splitTopLevel(projStr, ",")) {
          const asM = exprRaw.match(/^(.+?)\s+AS\s+([a-zA-Z0-9_]+)$/is);
          const core = asM ? asM[1].trim() : exprRaw.trim();
          const outKey = asM ? asM[2].trim() : core;

          const countM = core.match(/^COUNT\(\*\)$/i);
          const sumM = core.match(/^(?:COALESCE\()?(?:ROUND\()?SUM\((.+?)\)/i);
          if (countM) {
            outRow[outKey] = grp.length;
          } else if (sumM) {
            const inner = sumM[1].trim();
            const tot = grp.reduce((acc, row) => {
              const mul = inner.split("*").map((t) => Number(getColValue(t.trim(), row) || 0));
              return acc + (mul.length === 2 ? mul[0] * mul[1] : Number(getColValue(inner, row) || 0));
            }, 0);
            outRow[outKey] = Math.round(tot * 100) / 100;
          } else {
            outRow[outKey] = getColValue(core, grp[0]) ?? null;
          }
        }
        projected.push(outRow);
      }
    } else {
      projected = workingRows.map((row) => {
        const exprs = splitTopLevel(projStr, ",");
        const startsWithStar = exprs.some((x) => x === "*" || x.endsWith(".*"));
        const out = startsWithStar ? { ...row } : {};
        for (const exprRaw of exprs) {
          if (exprRaw === "*" || exprRaw.endsWith(".*")) continue;
          const asM = exprRaw.match(/^(.+?)\s+AS\s+([a-zA-Z0-9_]+)$/is);
          const core = asM ? asM[1].trim() : exprRaw.trim();
          const outKey = asM ? asM[2].trim() : core.split(".").pop();
          if (core === "__CART_ITEM_COUNT__" || core.includes("FROM ecom_cart_items")) {
            out[outKey] = (tables.ecom_cart_items || []).filter((ci) => Number(ci.cart_id) === Number(row.id)).length;
          } else {
            out[outKey] = evalExpr(core, row, []) ?? getColValue(core, row);
          }
        }
        // Strip alias prefixes from final row for clean consumer access
        const cleanOut = {};
        for (const [k, v] of Object.entries(out)) {
          if (!k.includes(".")) cleanOut[k] = v;
        }
        return cleanOut;
      });
    }

    // ORDER BY
    const ordM = tail.match(/^\s*ORDER\s+BY\s+(.+?)(?=\s+LIMIT|$)/is);
    if (ordM) {
      const specs = splitTopLevel(ordM[1], ",");
      projected.sort((a, b) => {
        for (const sp of specs) {
          const parts = sp.trim().split(/\s+/);
          const dir = parts[parts.length - 1]?.toUpperCase() === "DESC" ? -1 : 1;
          const colExpr = dir === -1 || parts[parts.length - 1]?.toUpperCase() === "ASC"
            ? parts.slice(0, -1).join(" ")
            : sp;
          const key = colExpr.replace(/.*?\./, "").trim();
          const av = a[key] ?? 0;
          const bv = b[key] ?? 0;
          if (av < bv) return -1 * dir;
          if (av > bv) return 1 * dir;
        }
        return 0;
      });
      tail = tail.slice(ordM[0].length);
    }

    // LIMIT / OFFSET
    const limM = tail.match(/^\s*LIMIT\s+(\?|\d+)(?:\s+OFFSET\s+(\?|\d+))?/i);
    if (limM) {
      const limitNum = limM[1] === "?" ? Number(pQueue.shift()) : Number(limM[1]);
      const offsetNum = limM[2] ? (limM[2] === "?" ? Number(pQueue.shift()) : Number(limM[2])) : 0;
      projected = projected.slice(offsetNum, offsetNum + limitNum);
    }

    return projected;
  }

  function executeInsert(sql, params) {
    const clean = sql.replace(/\s+/g, " ").trim();
    const m = clean.match(/^INSERT\s+(?:IGNORE\s+)?INTO\s+([^\s(]+)\s*\(([^)]+)\)\s*VALUES\s*\((.+?)\)(?:\s+ON\s+DUPLICATE\s+KEY\s+UPDATE\s+(.+))?$/is);
    if (!m) return { changes: 0, lastInsertRowid: 0 };

    const tblName = m[1].replace(/`/g, "");
    const cols = splitTopLevel(m[2], ",").map((c) => c.replace(/`/g, "").trim());
    const valExprs = splitTopLevel(m[3], ",");
    const dupClause = m[4] || null;
    const pQueue = [...params];

    const newRow = {
      id: ++autoSeq,
      fulfilled_qty: 0,
      returned_qty: 0,
      used_count: 0,
      delete_status: 0,
      active_status: 1,
      created_at: nowIsoSql(),
      updated_at: nowIsoSql()
    };
    cols.forEach((colName, idx) => {
      newRow[colName] = evalExpr(valExprs[idx], {}, pQueue);
    });

    if (!tables[tblName]) tables[tblName] = [];
    const uk = uniqueKeys[tblName];
    if (uk) {
      const existing = tables[tblName].find((r) => uk.every((k) => String(r[k] ?? "") === String(newRow[k] ?? "")));
      if (existing) {
        if (dupClause) {
          for (const assign of splitTopLevel(dupClause, ",")) {
            const eq = assign.indexOf("=");
            const lhs = assign.slice(0, eq).replace(/`/g, "").trim();
            const rhs = assign.slice(eq + 1).trim();
            existing[lhs] = evalExpr(rhs, newRow, pQueue);
          }
          existing.updated_at = nowIsoSql();
          return { changes: 1, lastInsertRowid: existing.id };
        }
        if (/IGNORE/i.test(clean)) return { changes: 0, lastInsertRowid: existing.id };
        const err = new Error(`ER_DUP_ENTRY: Duplicate entry for ${tblName}`);
        err.code = "ER_DUP_ENTRY";
        throw err;
      }
    }

    tables[tblName].push(newRow);
    return { changes: 1, lastInsertRowid: newRow.id };
  }

  function executeUpdate(sql, params) {
    const clean = sql.replace(/\s+/g, " ").trim();
    const m = clean.match(/^UPDATE\s+([^\s]+)\s+SET\s+(.+?)(?:\s+WHERE\s+(.+))?$/is);
    if (!m) return { changes: 0 };

    const tblName = m[1].replace(/`/g, "");
    const setClause = m[2];
    const whereClause = m[3] || null;
    const pQueue = [...params];
    const setParamCnt = countPlaceholders(setClause);
    const setParams = pQueue.splice(0, setParamCnt);
    const whereParams = pQueue;

    const list = tables[tblName] || [];
    let changes = 0;
    for (const row of list) {
      if (!whereClause || evalCondition(whereClause, row, [...whereParams])) {
        const localSetParams = [...setParams];
        for (const assign of splitTopLevel(setClause, ",")) {
          const eq = assign.indexOf("=");
          const lhs = assign.slice(0, eq).replace(/`/g, "").trim();
          const rhs = assign.slice(eq + 1).trim();
          row[lhs] = evalExpr(rhs, row, localSetParams);
        }
        row.updated_at = nowIsoSql();
        changes++;
      }
    }
    return { changes };
  }

  function executeDelete(sql, params) {
    const clean = sql.replace(/\s+/g, " ").trim();
    const m = clean.match(/^DELETE\s+FROM\s+([^\s]+)(?:\s+WHERE\s+(.+))?$/is);
    if (!m) return { changes: 0 };
    const tblName = m[1].replace(/`/g, "");
    const whereClause = m[2] || null;
    const before = (tables[tblName] || []).length;
    if (!whereClause) {
      tables[tblName] = [];
      return { changes: before };
    }
    tables[tblName] = (tables[tblName] || []).filter((r) => !evalCondition(whereClause, r, [...params]));
    return { changes: before - tables[tblName].length };
  }

  const mockDb = {
    __isInMemoryMock: true,
    exec() { return { changes: 0 }; },
    prepare(sql) {
      const trim = sql.trim();
      return {
        all(...params) {
          const flat = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
          if (/^SELECT/i.test(trim)) return executeSelect(trim, flat);
          return [];
        },
        get(...params) {
          const flat = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
          if (/^SELECT/i.test(trim)) {
            const rows = executeSelect(trim, flat);
            return rows[0] || undefined;
          }
          return undefined;
        },
        run(...params) {
          const flat = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
          if (/^INSERT/i.test(trim)) return executeInsert(trim, flat);
          if (/^UPDATE/i.test(trim)) return executeUpdate(trim, flat);
          if (/^DELETE/i.test(trim)) return executeDelete(trim, flat);
          return { changes: 0, lastInsertRowid: 0 };
        }
      };
    }
  };

  function install() {
    process.env.ECOM_SYNC_TX = "true";
    process.env.NODE_ENV = "test";
    const dbPath = path.join(ROOT, "src/config/database.js");
    const asyncPath = path.join(ROOT, "src/config/asyncDb.js");
    require.cache[dbPath] = {
      id: dbPath,
      filename: dbPath,
      loaded: true,
      exports: { db: mockDb, getSetting: () => null, setSetting: () => {} }
    };
    require.cache[asyncPath] = {
      id: asyncPath,
      filename: asyncPath,
      loaded: true,
      exports: { getAsyncPool: () => null, closeAsyncPool: async () => {} }
    };
  }

  return { tables, mockDb, install };
}

module.exports = { createEcomTestEnvironment };
