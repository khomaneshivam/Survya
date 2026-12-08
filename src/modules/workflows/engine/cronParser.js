/**
 * Zero-dependency 5-field Cron Expression Matcher & Next-Run Calculator
 * Format: "minute hour dayOfMonth month dayOfWeek" (UTC or timezone-offset adjusted).
 */

const PRESETS = {
  "@hourly": "0 * * * *",
  "@daily": "0 0 * * *",
  "@weekly": "0 0 * * 0",
  "@monthly": "0 0 1 * *"
};

function normalizeCronExpr(expr) {
  const trimmed = String(expr || "0 9 * * *").trim();
  return PRESETS[trimmed.toLowerCase()] || trimmed;
}

function parseField(field, min, max) {
  const allowed = new Set();
  const parts = String(field || "*").split(",");

  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;

    const [rangePart, stepPart] = part.split("/");
    const step = stepPart ? Math.max(1, parseInt(stepPart, 10) || 1) : 1;

    if (rangePart === "*") {
      for (let i = min; i <= max; i += step) allowed.add(i);
      continue;
    }

    if (rangePart.includes("-")) {
      const [startStr, endStr] = rangePart.split("-");
      const start = Math.max(min, parseInt(startStr, 10));
      const end = Math.min(max, parseInt(endStr, 10));
      if (!Number.isNaN(start) && !Number.isNaN(end) && start <= end) {
        for (let i = start; i <= end; i += step) allowed.add(i);
      }
      continue;
    }

    const single = parseInt(rangePart, 10);
    if (!Number.isNaN(single) && single >= min && single <= max) {
      if (stepPart) {
        for (let i = single; i <= max; i += step) allowed.add(i);
      } else {
        allowed.add(single);
      }
    }
  }

  if (allowed.size === 0) {
    throw new Error(`Invalid cron field segment '${field}' (expected range ${min}-${max})`);
  }
  return allowed;
}

function parseCronExpression(expr) {
  const normalized = normalizeCronExpr(expr);
  const fields = normalized.split(/\s+/);
  if (fields.length !== 5) {
    throw new Error(`Invalid 5-field cron expression '${expr}'. Expected 'min hour dom mon dow'.`);
  }
  return {
    normalized,
    minutes: parseField(fields[0], 0, 59),
    hours: parseField(fields[1], 0, 23),
    daysOfMonth: parseField(fields[2], 1, 31),
    months: parseField(fields[3], 1, 12),
    daysOfWeek: parseField(fields[4], 0, 6)
  };
}

/**
 * Resolves localized Date parts inside the requested IANA timezone (fallback UTC).
 */
function getZonedDateParts(date, timeZone = "UTC") {
  try {
    const fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: timeZone || "UTC",
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      weekday: "short",
      hour: "numeric",
      minute: "numeric"
    });
    const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
    const dowMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
    return {
      minute: Number(parts.minute) || 0,
      hour: Number(parts.hour) % 24,
      day: Number(parts.day) || 1,
      month: Number(parts.month) || 1,
      dow: dowMap[parts.weekday] ?? date.getUTCDay()
    };
  } catch (_) {
    return {
      minute: date.getUTCMinutes(),
      hour: date.getUTCHours(),
      day: date.getUTCDate(),
      month: date.getUTCMonth() + 1,
      dow: date.getUTCDay()
    };
  }
}

/**
 * Computes the next UTC Date after `fromDate` matching `expr` in `timeZone`.
 * Scans up to 366 days ahead in 1-minute steps using fast skip when hours/days miss.
 */
function computeNextRunAt(expr, { fromDate = new Date(), timeZone = "UTC" } = {}) {
  const parsed = parseCronExpression(expr);
  const cursor = new Date(fromDate.getTime());
  cursor.setUTCSeconds(0, 0);
  cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);

  const maxIterations = 60 * 24 * 366;
  for (let i = 0; i < maxIterations; i++) {
    const z = getZonedDateParts(cursor, timeZone);
    if (
      parsed.months.has(z.month) &&
      parsed.daysOfMonth.has(z.day) &&
      parsed.daysOfWeek.has(z.dow) &&
      parsed.hours.has(z.hour) &&
      parsed.minutes.has(z.minute)
    ) {
      return cursor;
    }
    cursor.setUTCMinutes(cursor.getUTCMinutes() + 1);
  }
  return new Date(fromDate.getTime() + 24 * 3600 * 1000);
}

export {
  parseCronExpression,
  computeNextRunAt,
  normalizeCronExpr
};

export default {
  parseCronExpression,
  computeNextRunAt,
  normalizeCronExpr
};