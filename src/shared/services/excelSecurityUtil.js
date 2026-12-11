/**
 * Hardened Spreadsheet Security & Parsing Utility
 * Enforces file extension, magic-byte signatures, ZIP decompression limits,
 * macro/external-reference blocking, untrusted formula neutralization,
 * leading-zero preservation, explicit date parsing, and CSV formula-injection escaping.
 */
import zlib from "node:zlib";
import XLSX from "xlsx";

const XLSX_MAGIC = [0x50, 0x4b, 0x03, 0x04];
const FORMULA_PREFIX_REGEX = /^[=+\-@\t\r]/;

function makeSecurityError(message, code, statusCode = 400) {
  const err = new Error(message);
  err.code = code;
  err.statusCode = statusCode;
  return err;
}

/**
 * Escapes arbitrary strings before CSV or Excel error-report export
 * to neutralize spreadsheet formula injection (CWE-1236).
 */
export function escapeCsvFormulaCell(value) {
  const raw = String(value ?? "");
  const neutralized = FORMULA_PREFIX_REGEX.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export function neutralizeFormulaText(value) {
  const raw = String(value ?? "");
  return FORMULA_PREFIX_REGEX.test(raw) ? `'${raw}` : raw;
}

/**
 * Validates uploaded spreadsheet filename, extension, byte size, and magic signature.
 */
export function validateSpreadsheetFile({
  originalname = "",
  mimetype = "",
  buffer,
  maxSizeMb = 25
} = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw makeSecurityError("Uploaded spreadsheet file is empty.", "EMPTY_FILE", 400);
  }

  const maxBytes = Math.max(1, Number(maxSizeMb || 25)) * 1024 * 1024;
  if (buffer.length > maxBytes) {
    throw makeSecurityError(
      `Workbook size (${(buffer.length / (1024 * 1024)).toFixed(2)} MB) exceeds maximum limit of ${maxSizeMb} MB.`,
      "OVERSIZED_WORKBOOK",
      413
    );
  }

  const cleanName = String(originalname || "").trim();
  const extMatch = cleanName.match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : "";

  if (!["xlsx", "csv"].includes(ext)) {
    throw makeSecurityError(
      `Unsupported file extension '.${ext || "unknown"}'. Only .xlsx and .csv files are permitted.`,
      "INVALID_FILE_EXTENSION",
      400
    );
  }

  if (ext === "xlsx") {
    const isPk =
      buffer.length >= 4 &&
      buffer[0] === XLSX_MAGIC[0] &&
      buffer[1] === XLSX_MAGIC[1] &&
      buffer[2] === XLSX_MAGIC[2] &&
      buffer[3] === XLSX_MAGIC[3];
    if (!isPk) {
      throw makeSecurityError(
        "Invalid XLSX file signature. File content does not match a valid ZIP/XLSX archive.",
        "INVALID_FILE_SIGNATURE",
        400
      );
    }
  } else {
    // Reject binary or disguised ZIP archives uploaded with a .csv extension
    const hasPkHeader = buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b;
    const sample = buffer.subarray(0, Math.min(4096, buffer.length));
    const hasNullByte = sample.includes(0x00);
    if (hasPkHeader || hasNullByte) {
      throw makeSecurityError(
        "Invalid CSV file signature. Binary or compressed content cannot be imported as CSV.",
        "INVALID_FILE_SIGNATURE",
        400
      );
    }
  }

  void mimetype;
  return { ext, byteLength: buffer.length };
}

/**
 * Inspects ZIP Central Directory entries inside an XLSX buffer BEFORE SheetJS parses it.
 * Blocks ZIP bombs (excessive uncompressed size or compression ratio), VBA macros, and external links.
 */
export function inspectXlsxZipSecurity(buffer, {
  maxUncompressedBytes = 50 * 1024 * 1024,
  maxCompressionRatio = 100,
  maxEntries = 1000
} = {}) {
  // Locate End of Central Directory (PK\x05\x06) scanning backwards cleanly
  let eocdOffset = -1;
  const minScan = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minScan; i--) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset < 0) {
    throw makeSecurityError(
      "Malformed XLSX ZIP archive: Central Directory trailer missing.",
      "MALICIOUS_WORKBOOK",
      400
    );
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries > maxEntries || cdOffset + cdSize > buffer.length) {
    throw makeSecurityError(
      "XLSX archive exceeds ZIP structure or entry count limits.",
      "ZIP_DECOMPRESSION_LIMIT",
      400
    );
  }

  let cursor = cdOffset;
  let totalUncompressed = 0;
  let totalCompressed = 0;
  const entries = [];

  for (let idx = 0; idx < totalEntries && cursor + 46 <= cdOffset + cdSize; idx++) {
    if (
      buffer[cursor] !== 0x50 ||
      buffer[cursor + 1] !== 0x4b ||
      buffer[cursor + 2] !== 0x01 ||
      buffer[cursor + 3] !== 0x02
    ) {
      throw makeSecurityError("Corrupted XLSX ZIP central directory header.", "MALICIOUS_WORKBOOK", 400);
    }

    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);

    const fileName = buffer
      .subarray(cursor + 46, cursor + 46 + fileNameLen)
      .toString("utf8");
    const lowerName = fileName.toLowerCase();

    totalUncompressed += uncompressedSize;
    totalCompressed += compressedSize;

    // 1. Block VBA macros, activeX controls, and OLE embedded objects
    if (
      lowerName.includes("vbaproject") ||
      lowerName.endsWith(".bin") && !lowerName.includes("printersettings") ||
      lowerName.includes("xl/activex/") ||
      lowerName.includes("xl/embeddings/")
    ) {
      throw makeSecurityError(
        `Workbook contains prohibited macro or embedded binary payload (${fileName}).`,
        "MALICIOUS_WORKBOOK",
        400
      );
    }

    // 2. Block external workbook links and remote data connections
    if (
      lowerName.includes("xl/externallinks") ||
      lowerName.includes("xl/connections.xml") ||
      lowerName.includes("xl/querytables")
    ) {
      throw makeSecurityError(
        `Workbook contains external workbook references or connections (${fileName}), which are prohibited.`,
        "EXTERNAL_WORKBOOK_REFERENCE",
        400
      );
    }

    // 3. Enforce uncompressed size cap and compression ratio against ZIP bombs
    if (totalUncompressed > maxUncompressedBytes) {
      throw makeSecurityError(
        `Workbook uncompressed content (${totalUncompressed} bytes) exceeds maximum decompression limit (${maxUncompressedBytes} bytes).`,
        "ZIP_DECOMPRESSION_LIMIT",
        400
      );
    }
    if (compressedSize > 0 && uncompressedSize / compressedSize > maxCompressionRatio && uncompressedSize > 1024 * 1024) {
      throw makeSecurityError(
        `Workbook entry '${fileName}' exceeded maximum compression ratio (${maxCompressionRatio}:1).`,
        "ZIP_DECOMPRESSION_LIMIT",
        400
      );
    }

    // 4. Inspect .rels XML entries (small, safe inflate bounded to 256KB) for TargetMode="External"
    if (lowerName.endsWith(".rels") && localHeaderOffset + 30 <= buffer.length) {
      if (
        buffer[localHeaderOffset] === 0x50 &&
        buffer[localHeaderOffset + 1] === 0x4b &&
        buffer[localHeaderOffset + 2] === 0x03 &&
        buffer[localHeaderOffset + 3] === 0x04
      ) {
        const lhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
        const lhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
        const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
        const sliceLen = compressedSize;
        if (dataStart + sliceLen <= buffer.length && uncompressedSize <= 256 * 1024) {
          let relText = "";
          try {
            const payloadSlice = buffer.subarray(dataStart, dataStart + sliceLen);
            relText = compressionMethod === 0
              ? payloadSlice.toString("utf8")
              : compressionMethod === 8
                ? zlib.inflateRawSync(payloadSlice, { maxOutputLength: 256 * 1024 }).toString("utf8")
                : "";
          } catch (_) {
            throw makeSecurityError(`Compressed relationship XML '${fileName}' exceeded safety bounds.`, "ZIP_DECOMPRESSION_LIMIT", 400);
          }
          if (/TargetMode\s*=\s*["']External["']/i.test(relText) && !/https?:\/\/schemas\./i.test(relText)) {
            if (!/Target\s*=\s*["']https?:\/\/(?:www\.)?w3\.org/i.test(relText)) {
              throw makeSecurityError(
                `Workbook contains external relationship link in '${fileName}', which is prohibited.`,
                "EXTERNAL_WORKBOOK_REFERENCE",
                400
              );
            }
          }
        }
      }
    }

    entries.push({ fileName, compressedSize, uncompressedSize });
    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  return {
    entryCount: entries.length,
    totalCompressed,
    totalUncompressed
  };
}

/**
 * Parses an explicit date safely without ambiguous locale flipping.
 * Accepts ISO YYYY-MM-DD, or requires explicit DD/MM/YYYY vs MM/DD/YYYY format declaration when ambiguous (<=12).
 */
export function parseExplicitDate(rawValue, { declaredFormat = "YYYY-MM-DD" } = {}) {
  const raw = String(rawValue ?? "").trim();
  if (!raw) return { valid: true, value: null };

  // Unambiguous ISO format: YYYY-MM-DD
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const [, yStr, mStr, dStr] = isoMatch;
    const y = Number(yStr), m = Number(mStr), d = Number(dStr);
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d) {
      return { valid: true, value: `${yStr}-${mStr}-${dStr}` };
    }
    return { valid: false, errorCode: "INVALID_DATE", reason: `Calendar date '${raw}' does not exist.` };
  }

  // Slash or dash numeric format: A/B/YYYY
  const slashMatch = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (slashMatch) {
    const first = Number(slashMatch[1]);
    const second = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    const fmt = String(declaredFormat || "YYYY-MM-DD").toUpperCase();

    if (first <= 12 && second <= 12 && first !== second && fmt !== "DD/MM/YYYY" && fmt !== "MM/DD/YYYY") {
      return {
        valid: false,
        errorCode: "AMBIGUOUS_DATE",
        reason: `Ambiguous date '${raw}'. Use ISO YYYY-MM-DD or declare explicit sheet date format.`
      };
    }

    let day, month;
    if (fmt === "MM/DD/YYYY") {
      month = first;
      day = second;
    } else if (fmt === "DD/MM/YYYY") {
      day = first;
      month = second;
    } else if (first > 12) {
      day = first;
      month = second;
    } else if (second > 12) {
      month = first;
      day = second;
    } else {
      // Equal numbers like 05/05/2026
      day = first;
      month = second;
    }

    const dt = new Date(Date.UTC(year, month - 1, day));
    if (dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day) {
      const mStr = String(month).padStart(2, "0");
      const dStr = String(day).padStart(2, "0");
      return { valid: true, value: `${year}-${mStr}-${dStr}` };
    }
    return { valid: false, errorCode: "INVALID_DATE", reason: `Calendar date '${raw}' is invalid.` };
  }

  return {
    valid: false,
    errorCode: "AMBIGUOUS_DATE",
    reason: `Unrecognized or ambiguous date format '${raw}'. Expected YYYY-MM-DD.`
  };
}

/**
 * Parses XLSX or CSV safely with zero formula execution, leading-zero preservation,
 * and configurable row/sheet safety caps.
 */
export function parseSpreadsheetSafely({
  buffer,
  originalname = "import.xlsx",
  mimetype = "",
  maxSizeMb = 25,
  maxRows = 5000,
  maxUncompressedBytes = 50 * 1024 * 1024,
  rejectFormulas = true
} = {}) {
  const { ext } = validateSpreadsheetFile({ originalname, mimetype, buffer, maxSizeMb });

  if (ext === "xlsx") {
    inspectXlsxZipSecurity(buffer, { maxUncompressedBytes });
  }

  let workbook;
  try {
    workbook = XLSX.read(buffer, {
      type: "buffer",
      raw: false,
      cellDates: false,
      cellFormula: true,
      cellNF: true,
      bookVBA: false,
      codepage: 65001
    });
  } catch (err) {
    throw makeSecurityError(`Unable to read ${ext.toUpperCase()} workbook safely: ${err.message}`, "MALFORMED_WORKBOOK", 400);
  }

  const sheetNames = Array.isArray(workbook?.SheetNames) ? workbook.SheetNames : [];
  if (sheetNames.length === 0) {
    throw makeSecurityError("Workbook contains no readable worksheets.", "EMPTY_WORKBOOK", 400);
  }

  const sheets = {};
  const formulaViolations = [];
  let totalDataRows = 0;

  for (const sheetName of sheetNames) {
    const ws = workbook.Sheets[sheetName];
    if (!ws || !ws["!ref"]) continue;

    // Inspect cell AST directly to detect formulas & preserve formatted strings (including leading zeros)
    const range = XLSX.utils.decode_range(ws["!ref"]);
    const headerRowIdx = range.s.r;
    const headers = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const addr = XLSX.utils.encode_cell({ r: headerRowIdx, c });
      const cell = ws[addr];
      const hVal = cell ? String(cell.w !== undefined ? cell.w : (cell.v ?? "")).trim() : "";
      headers.push(hVal || `Column_${c + 1}`);
    }

    const rows = [];
    for (let r = headerRowIdx + 1; r <= range.e.r; r++) {
      const rowObj = {};
      let nonEmpty = false;
      for (let c = range.s.c; c <= range.e.c; c++) {
        const colName = headers[c - range.s.c];
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = ws[addr];
        if (!cell) {
          rowObj[colName] = "";
          continue;
        }
        const rawText = cell.w !== undefined && cell.w !== null ? String(cell.w) : String(cell.v ?? "");
        const hasFormula = Boolean(cell.f) || (ext === "csv" && rawText.trim().startsWith("="));

        if (hasFormula) {
          formulaViolations.push({
            sheetName,
            rowNumber: r + 1,
            columnName: colName,
            errorCode: "FORMULA_NOT_ALLOWED",
            explanation: `Untrusted formula expression detected in '${colName}' (formula evaluation is disabled).`,
            rawValuePreview: String(cell.f ? `=${cell.f}` : rawText).slice(0, 80)
          });
          rowObj[colName] = "";
          nonEmpty = true;
          continue;
        }

        // Preserve leading zeros whenever string or formatted text starts with '0' (e.g. '004123 or Excel text cell)
        const trimmed = rawText.trim();
        if (trimmed !== "") nonEmpty = true;
        rowObj[colName] = trimmed;
      }

      if (nonEmpty) {
        rows.push({ __rowNumber: r + 1, data: rowObj });
      }
    }

    if (String(sheetName).toUpperCase() !== "README") {
      totalDataRows += rows.length;
      if (totalDataRows > Number(maxRows || 5000)) {
        throw makeSecurityError(
          `Workbook exceeds maximum allowed row limit (${maxRows} data rows). Split into smaller batches or adjust BUSINESS_IMPORT_MAX_ROWS.`,
          "EXCESSIVE_ROW_COUNT",
          413
        );
      }
    }

    sheets[sheetName] = {
      sheetName,
      headers,
      rowCount: rows.length,
      rows
    };
  }

  return {
    fileType: ext,
    sheetNames: Object.keys(sheets),
    totalDataRows,
    sheets,
    formulaViolations,
    rejectFormulas
  };
}

export default {
  escapeCsvFormulaCell,
  neutralizeFormulaText,
  validateSpreadsheetFile,
  inspectXlsxZipSecurity,
  parseExplicitDate,
  parseSpreadsheetSafely
};
