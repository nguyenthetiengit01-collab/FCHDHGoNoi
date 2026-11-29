/**
 * Shared serialization, validation, and topological ordering helpers for
 * Backup/Restore v2 & v3 (SQLite and Turso libSQL).
 */

export const SUPPORTED_BACKUP_VERSIONS = new Set([2, 3]);

export function encodeValue(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Uint8Array || Buffer.isBuffer(value)) {
    return {
      __type: "blob",
      encoding: "base64",
      data: Buffer.from(value).toString("base64"),
    };
  }
  if (value instanceof ArrayBuffer) {
    return {
      __type: "blob",
      encoding: "base64",
      data: Buffer.from(new Uint8Array(value)).toString("base64"),
    };
  }
  if (typeof value === "bigint") {
    return Number.isSafeInteger(Number(value)) ? Number(value) : value.toString();
  }
  return value;
}

export function decodeValue(value) {
  if (value === null || value === undefined) return null;
  if (
    typeof value === "object" &&
    !Array.isArray(value) &&
    value.__type === "blob" &&
    value.encoding === "base64" &&
    typeof value.data === "string"
  ) {
    return Buffer.from(value.data, "base64");
  }
  return value;
}

export function encodeRow(row) {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, encodeValue(v)])
  );
}

export function decodeRow(row) {
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, decodeValue(v)])
  );
}

export function isValidIdentifier(name) {
  return typeof name === "string" && /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name);
}

function unquoteSqlIdentifier(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/""/g, '"');
  }
  if (trimmed.startsWith("`") && trimmed.endsWith("`") && trimmed.length >= 2) {
    return trimmed.slice(1, -1).replace(/``/g, "`");
  }
  if (trimmed.startsWith("[") && trimmed.endsWith("]") && trimmed.length >= 2) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function splitTopLevelSqlItems(body) {
  const items = [];
  let current = "";
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inBracket = false;

  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    const next = body[i + 1];

    if (inSingle) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      current += ch;
      if (ch === '"' && next === '"') {
        current += next;
        i += 1;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inBacktick) {
      current += ch;
      if (ch === "`" && next === "`") {
        current += next;
        i += 1;
      } else if (ch === "`") {
        inBacktick = false;
      }
      continue;
    }
    if (inBracket) {
      current += ch;
      if (ch === "]") {
        inBracket = false;
      }
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      current += ch;
    } else if (ch === '"') {
      inDouble = true;
      current += ch;
    } else if (ch === "`") {
      inBacktick = true;
      current += ch;
    } else if (ch === "[") {
      inBracket = true;
      current += ch;
    } else if (ch === "(") {
      depth += 1;
      current += ch;
    } else if (ch === ")") {
      depth -= 1;
      current += ch;
    } else if (ch === "," && depth === 0) {
      if (current.trim()) items.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) items.push(current.trim());
  return items;
}

const SQL_IDENT_SOURCE = `(?:"(?:[^"]|"")+"|\\\`(?:[^\\\`]|\\\`\\\`)+\\\`|\\[[^\\]]+\\]|[a-zA-Z_][a-zA-Z0-9_]*)`;

function scanAndStripSql(sql, contextLabel, { allowInternalSemicolons = false } = {}) {
  if (typeof sql !== "string" || !sql.trim()) {
    throw new Error(`Invalid v3 backup file: empty DDL for ${contextLabel}.`);
  }

  let stripped = "";
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inBracket = false;
  let inLineComment = false;
  let inBlockComment = false;
  let parenDepth = 0;
  const topLevelSemicolons = [];

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      if (ch === "\n") {
        inLineComment = false;
        stripped += "\n";
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === "*" && next === "/") {
        inBlockComment = false;
        stripped += " ";
        i += 1;
      }
      continue;
    }
    if (inSingle) {
      stripped += ch;
      if (ch === "'" && next === "'") {
        stripped += next;
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      stripped += ch;
      if (ch === '"' && next === '"') {
        stripped += next;
        i += 1;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inBacktick) {
      stripped += ch;
      if (ch === "`" && next === "`") {
        stripped += next;
        i += 1;
      } else if (ch === "`") {
        inBacktick = false;
      }
      continue;
    }
    if (inBracket) {
      stripped += ch;
      if (ch === "]") {
        inBracket = false;
      }
      continue;
    }

    if (ch === "-" && next === "-") {
      inLineComment = true;
      stripped += " ";
      i += 1;
      continue;
    }
    if (ch === "/" && next === "*") {
      inBlockComment = true;
      stripped += " ";
      i += 1;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      stripped += ch;
    } else if (ch === '"') {
      inDouble = true;
      stripped += ch;
    } else if (ch === "`") {
      inBacktick = true;
      stripped += ch;
    } else if (ch === "[") {
      inBracket = true;
      stripped += ch;
    } else if (ch === "(") {
      parenDepth += 1;
      stripped += ch;
    } else if (ch === ")") {
      parenDepth -= 1;
      if (parenDepth < 0) {
        throw new Error(`Invalid v3 backup file: unmatched ')' in DDL for ${contextLabel}.`);
      }
      stripped += ch;
    } else if (ch === ";") {
      topLevelSemicolons.push(stripped.length);
      stripped += ch;
    } else {
      stripped += ch;
    }
  }

  if (inSingle || inDouble || inBacktick || inBracket || inBlockComment) {
    throw new Error(
      `Invalid v3 backup file: unterminated string, identifier, or comment in DDL for ${contextLabel}.`
    );
  }
  if (parenDepth !== 0) {
    throw new Error(`Invalid v3 backup file: unbalanced parentheses in DDL for ${contextLabel}.`);
  }

  if (!allowInternalSemicolons) {
    if (topLevelSemicolons.length > 1) {
      throw new Error(
        `Invalid v3 backup file: multi-statement DDL is forbidden for ${contextLabel}.`
      );
    }
    if (topLevelSemicolons.length === 1) {
      const after = stripped.slice(topLevelSemicolons[0] + 1).trim();
      if (after.length > 0) {
        throw new Error(
          `Invalid v3 backup file: multi-statement DDL is forbidden for ${contextLabel}.`
        );
      }
    }
  }

  return stripped;
}

function findMatchingParen(sql, openIdx) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inBracket = false;

  for (let i = openIdx; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (inSingle) {
      if (ch === "'" && next === "'") i += 1;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') i += 1;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inBacktick) {
      if (ch === "`" && next === "`") i += 1;
      else if (ch === "`") inBacktick = false;
      continue;
    }
    if (inBracket) {
      if (ch === "]") inBracket = false;
      continue;
    }
    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === "`") inBacktick = true;
    else if (ch === "[") inBracket = true;
    else if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitOutsideQuotes(sql, delimiter = ";") {
  const parts = [];
  let current = "";
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inBracket = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (inSingle) {
      current += ch;
      if (ch === "'" && next === "'") { current += next; i += 1; }
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      current += ch;
      if (ch === '"' && next === '"') { current += next; i += 1; }
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inBacktick) {
      current += ch;
      if (ch === "`" && next === "`") { current += next; i += 1; }
      else if (ch === "`") inBacktick = false;
      continue;
    }
    if (inBracket) {
      current += ch;
      if (ch === "]") inBracket = false;
      continue;
    }
    if (ch === "'") { inSingle = true; current += ch; }
    else if (ch === '"') { inDouble = true; current += ch; }
    else if (ch === "`") { inBacktick = true; current += ch; }
    else if (ch === "[") { inBracket = true; current += ch; }
    else if (ch === delimiter) {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

/**
 * Parses column names from a SQLite CREATE TABLE DDL statement and verifies
 * that the declared table name matches expectedTableName and has no trailing statements.
 * @param {string} ddl
 * @param {string} expectedTableName
 * @returns {Set<string>}
 */
export function parseCreateTableColumns(ddl, expectedTableName) {
  const stripped = scanAndStripSql(ddl, `table "${expectedTableName}"`);
  const trimmed = stripped.trim();

  const headerMatch = trimmed.match(
    new RegExp(
      `^CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(${SQL_IDENT_SOURCE})\\s*\\(`,
      "i"
    )
  );
  if (!headerMatch) {
    throw new Error(
      `Invalid v3 backup file: DDL for "${expectedTableName}" is not a valid CREATE TABLE statement.`
    );
  }

  const declaredTable = unquoteSqlIdentifier(headerMatch[1]);
  if (declaredTable !== expectedTableName) {
    throw new Error(
      `Invalid v3 backup file: DDL table name "${declaredTable}" does not match objects.tables name "${expectedTableName}".`
    );
  }

  const openIdx = trimmed.indexOf("(");
  const closeIdx = findMatchingParen(trimmed, openIdx);
  if (closeIdx === -1) {
    throw new Error(
      `Invalid v3 backup file: malformed parentheses in CREATE TABLE DDL for "${expectedTableName}".`
    );
  }

  const trailing = trimmed.slice(closeIdx + 1).trim();
  if (!/^(?:(?:WITHOUT\s+ROWID(?:\s*,\s*STRICT)?|STRICT(?:\s*,\s*WITHOUT\s+ROWID)?)\s*)?;?$/i.test(trailing)) {
    throw new Error(
      `Invalid v3 backup file: unexpected trailing clause "${trailing}" in CREATE TABLE DDL for "${expectedTableName}".`
    );
  }

  const body = trimmed.slice(openIdx + 1, closeIdx);
  const items = splitTopLevelSqlItems(body);
  const columns = new Set();

  for (const item of items) {
    if (/^(CONSTRAINT|PRIMARY\s+KEY|FOREIGN\s+KEY|UNIQUE|CHECK)\b/i.test(item)) {
      continue;
    }
    const colMatch = item.match(
      /^("(?:[^"]|"")+"|`(?:[^`]|``)+`|\[[^\]]+\]|[a-zA-Z_][a-zA-Z0-9_]*)(?:\s|$)/
    );
    if (!colMatch) {
      throw new Error(
        `Invalid v3 backup file: malformed column definition "${item}" in table "${expectedTableName}".`
      );
    }
    const colName = unquoteSqlIdentifier(colMatch[1]);
    if (!isValidIdentifier(colName)) {
      throw new Error(
        `Invalid v3 backup file: unsafe column name "${colName}" in DDL for "${expectedTableName}".`
      );
    }
    if (columns.has(colName)) {
      throw new Error(
        `Invalid v3 backup file: duplicate column "${colName}" in DDL for "${expectedTableName}".`
      );
    }
    columns.add(colName);
  }

  if (columns.size === 0) {
    throw new Error(
      `Invalid v3 backup file: CREATE TABLE DDL for "${expectedTableName}" declares zero columns.`
    );
  }
  return columns;
}

export function validateCreateIndexDdl(ddl, expectedIndexName, allowedTableNames = null) {
  const stripped = scanAndStripSql(ddl, `index "${expectedIndexName}"`).trim();
  const headerMatch = stripped.match(
    new RegExp(
      `^CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(${SQL_IDENT_SOURCE})\\s+ON\\s+(${SQL_IDENT_SOURCE})\\s*\\(`,
      "i"
    )
  );
  if (!headerMatch) {
    throw new Error(
      `Invalid v3 backup file: DDL for "${expectedIndexName}" is not a valid CREATE INDEX statement.`
    );
  }

  const declaredIndex = unquoteSqlIdentifier(headerMatch[1]);
  if (declaredIndex !== expectedIndexName) {
    throw new Error(
      `Invalid v3 backup file: DDL index name "${declaredIndex}" does not match objects.indexes name "${expectedIndexName}".`
    );
  }

  const targetTable = unquoteSqlIdentifier(headerMatch[2]);
  if (!isValidIdentifier(targetTable)) {
    throw new Error(
      `Invalid v3 backup file: unsafe target table "${targetTable}" in index "${expectedIndexName}".`
    );
  }
  if (allowedTableNames && !allowedTableNames.has(targetTable)) {
    throw new Error(
      `Invalid v3 backup file: index "${expectedIndexName}" references unknown table "${targetTable}".`
    );
  }

  const openIdx = stripped.indexOf("(", headerMatch[0].length - 1);
  const closeIdx = findMatchingParen(stripped, openIdx);
  if (closeIdx === -1 || !stripped.slice(openIdx + 1, closeIdx).trim()) {
    throw new Error(
      `Invalid v3 backup file: malformed column list in CREATE INDEX DDL for "${expectedIndexName}".`
    );
  }

  const trailing = stripped.slice(closeIdx + 1).trim();
  if (trailing && !/^(?:WHERE\s+[\s\S]+)?;?$/i.test(trailing) && trailing !== ";") {
    throw new Error(
      `Invalid v3 backup file: unexpected trailing clause "${trailing}" in CREATE INDEX DDL for "${expectedIndexName}".`
    );
  }
}

export function validateCreateViewDdl(ddl, expectedViewName) {
  const stripped = scanAndStripSql(ddl, `view "${expectedViewName}"`).trim();
  const headerMatch = stripped.match(
    new RegExp(
      `^CREATE\\s+VIEW\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(${SQL_IDENT_SOURCE})\\s*`,
      "i"
    )
  );
  if (!headerMatch) {
    throw new Error(
      `Invalid v3 backup file: DDL for "${expectedViewName}" is not a valid CREATE VIEW statement.`
    );
  }

  const declaredView = unquoteSqlIdentifier(headerMatch[1]);
  if (declaredView !== expectedViewName) {
    throw new Error(
      `Invalid v3 backup file: DDL view name "${declaredView}" does not match objects.views name "${expectedViewName}".`
    );
  }

  let rest = stripped.slice(headerMatch[0].length).trim();
  if (rest.startsWith("(")) {
    const closeIdx = findMatchingParen(rest, 0);
    if (closeIdx === -1) {
      throw new Error(
        `Invalid v3 backup file: malformed column list in CREATE VIEW DDL for "${expectedViewName}".`
      );
    }
    rest = rest.slice(closeIdx + 1).trim();
  }

  if (!/^AS\s+(?:SELECT|WITH)\b/i.test(rest)) {
    throw new Error(
      `Invalid v3 backup file: CREATE VIEW DDL for "${expectedViewName}" must contain AS SELECT/WITH.`
    );
  }
}

const PROTECTED_TRIGGER_TABLES = new Set([
  "players",
  "schema_migrations",
  "media_upload_records",
]);

const PROTECTED_TRIGGER_COLUMNS = new Set([
  "pin_code",
  "access_role",
  "must_change_pin",
]);

export function normalizeTriggerDdl(sql) {
  const stripped = scanAndStripSql(sql, "trigger", {
    allowInternalSemicolons: true,
  });

  let out = "";
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inBracket = false;
  let pendingSpace = false;

  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    const next = stripped[i + 1];

    if (inSingle) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += next;
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      out += ch;
      if (ch === '"' && next === '"') {
        out += next;
        i += 1;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inBacktick) {
      out += ch;
      if (ch === "`" && next === "`") {
        out += next;
        i += 1;
      } else if (ch === "`") {
        inBacktick = false;
      }
      continue;
    }
    if (inBracket) {
      out += ch;
      if (ch === "]") {
        inBracket = false;
      }
      continue;
    }

    if (/\s/.test(ch)) {
      if (out.length > 0) pendingSpace = true;
      continue;
    }

    if (pendingSpace) {
      out += " ";
      pendingSpace = false;
    }

    if (ch === "'") inSingle = true;
    else if (ch === '"') inDouble = true;
    else if (ch === "`") inBacktick = true;
    else if (ch === "[") inBracket = true;

    out += ch;
  }

  if (inSingle || inDouble || inBacktick || inBracket) {
    throw new Error("Invalid v3 backup file: unterminated literal or identifier in trigger DDL.");
  }

  return out.replace(/(?:\s*;)+$/, "").trim();
}

/**
 * Creates an immutable read-only lookup registry for verified triggers.
 * Separates lookup rights from registration so external/runtime callers
 * cannot mutate the Production registry.
 */
export function createTrustedTriggerRegistry(entries = []) {
  const internalMap = new Map(entries);
  return Object.freeze({
    has(name) {
      return internalMap.has(name);
    },
    get(name) {
      return internalMap.get(name);
    },
    get size() {
      return internalMap.size;
    },
  });
}

/**
 * Verified project triggers from trusted schema/migrations (`src/lib/db.ts`,
 * `scripts/migrations/*`). Production schema currently defines 0 triggers;
 * any future trigger must be explicitly registered here after security review.
 */
export const TRUSTED_PROJECT_TRIGGERS = createTrustedTriggerRegistry();

export function validateCreateTriggerDdl(
  ddl,
  expectedTriggerName,
  allowedTableNames = null,
  options = {}
) {
  const { trustedTriggers = null } = options;
  const stripped = scanAndStripSql(ddl, `trigger "${expectedTriggerName}"`, {
    allowInternalSemicolons: true,
  }).trim();

  const headerMatch = stripped.match(
    new RegExp(
      `^CREATE\\s+TRIGGER\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?(${SQL_IDENT_SOURCE})\\s+(?:BEFORE|AFTER|INSTEAD\\s+OF)\\s+(?:INSERT|DELETE|UPDATE(?:\\s+OF\\s+[\\s\\S]+?)?)\\s+ON\\s+(${SQL_IDENT_SOURCE})\\b`,
      "i"
    )
  );
  if (!headerMatch) {
    throw new Error(
      `Invalid v3 backup file: DDL for "${expectedTriggerName}" is not a valid CREATE TRIGGER statement.`
    );
  }

  const declaredTrigger = unquoteSqlIdentifier(headerMatch[1]);
  if (declaredTrigger !== expectedTriggerName) {
    throw new Error(
      `Invalid v3 backup file: DDL trigger name "${declaredTrigger}" does not match objects.triggers name "${expectedTriggerName}".`
    );
  }

  const targetObject = unquoteSqlIdentifier(headerMatch[2]);
  if (!isValidIdentifier(targetObject) || targetObject.toLowerCase().startsWith("sqlite_")) {
    throw new Error(
      `Invalid v3 backup file: unsafe target object "${targetObject}" in trigger "${expectedTriggerName}".`
    );
  }
  if (allowedTableNames && !allowedTableNames.has(targetObject)) {
    throw new Error(
      `Invalid v3 backup file: trigger "${expectedTriggerName}" targets unknown table "${targetObject}".`
    );
  }

  // Scan outside quotes from after headerMatch to find BEGIN ... END
  const afterHeaderStart = headerMatch[0].length;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inBracket = false;
  let beginEndIdx = -1;
  let caseDepth = 0;
  let triggerEndEndIdx = -1;

  for (let i = afterHeaderStart; i < stripped.length; i++) {
    const ch = stripped[i];
    const next = stripped[i + 1];
    if (inSingle) {
      if (ch === "'" && next === "'") i += 1;
      else if (ch === "'") inSingle = false;
      continue;
    }
    if (inDouble) {
      if (ch === '"' && next === '"') i += 1;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inBacktick) {
      if (ch === "`" && next === "`") i += 1;
      else if (ch === "`") inBacktick = false;
      continue;
    }
    if (inBracket) {
      if (ch === "]") inBracket = false;
      continue;
    }
    if (ch === "'") { inSingle = true; continue; }
    if (ch === '"') { inDouble = true; continue; }
    if (ch === "`") { inBacktick = true; continue; }
    if (ch === "[") { inBracket = true; continue; }

    if (beginEndIdx === -1 && ch === ";") {
      throw new Error(
        `Invalid v3 backup file: unexpected semicolon before BEGIN in trigger "${expectedTriggerName}".`
      );
    }

    if (/[a-zA-Z_]/.test(ch) && (i === 0 || !/[a-zA-Z0-9_]/.test(stripped[i - 1]))) {
      let j = i;
      while (j < stripped.length && /[a-zA-Z0-9_]/.test(stripped[j])) j += 1;
      const word = stripped.slice(i, j).toUpperCase();
      if (beginEndIdx === -1) {
        if (word === "BEGIN") {
          beginEndIdx = j;
        }
      } else {
        if (word === "CASE") {
          caseDepth += 1;
        } else if (word === "END") {
          if (caseDepth > 0) {
            caseDepth -= 1;
          } else {
            triggerEndEndIdx = j;
            break;
          }
        }
      }
      i = j - 1;
    }
  }

  if (beginEndIdx === -1 || triggerEndEndIdx === -1) {
    throw new Error(
      `Invalid v3 backup file: trigger "${expectedTriggerName}" must contain balanced BEGIN ... END.`
    );
  }

  const trailing = stripped.slice(triggerEndEndIdx).trim();
  if (trailing !== "" && trailing !== ";") {
    throw new Error(
      `Invalid v3 backup file: multi-statement DDL after END is forbidden for trigger "${expectedTriggerName}".`
    );
  }

  const body = stripped.slice(beginEndIdx, triggerEndEndIdx - 3).trim();
  const bodyStatements = splitOutsideQuotes(body, ";")
    .map((s) => s.trim())
    .filter(Boolean);
  if (bodyStatements.length === 0) {
    throw new Error(
      `Invalid v3 backup file: trigger "${expectedTriggerName}" has an empty BEGIN ... END body.`
    );
  }

  const tableRefRegex = new RegExp(
    `\\b(?:INSERT(?:\\s+OR\\s+\\w+)?\\s+INTO|REPLACE\\s+INTO|UPDATE(?:\\s+OR\\s+\\w+)?|DELETE\\s+FROM|FROM|JOIN)\\s+(${SQL_IDENT_SOURCE})`,
    "gi"
  );
  const writeTargetRegex = new RegExp(
    `\\b(?:INSERT(?:\\s+OR\\s+\\w+)?\\s+INTO|REPLACE\\s+INTO|UPDATE(?:\\s+OR\\s+\\w+)?|DELETE\\s+FROM)\\s+(${SQL_IDENT_SOURCE})`,
    "gi"
  );

  for (const stmt of bodyStatements) {
    if (!/^(?:INSERT|UPDATE|DELETE|SELECT|WITH)\b/i.test(stmt)) {
      throw new Error(
        `Invalid v3 backup file: forbidden statement in trigger "${expectedTriggerName}" body.`
      );
    }

    if (/\bsqlite_(?:sequence|master|schema|temp_master)\b/i.test(stmt)) {
      throw new Error(
        `Invalid v3 backup file: trigger "${expectedTriggerName}" must not access SQLite system tables.`
      );
    }

    for (const col of PROTECTED_TRIGGER_COLUMNS) {
      if (new RegExp(`\\b${col}\\b`, "i").test(stmt)) {
        throw new Error(
          `Invalid v3 backup file: trigger "${expectedTriggerName}" must not reference protected column "${col}".`
        );
      }
    }

    writeTargetRegex.lastIndex = 0;
    let writeMatch;
    while ((writeMatch = writeTargetRegex.exec(stmt)) !== null) {
      const writeTable = unquoteSqlIdentifier(writeMatch[1]);
      if (
        writeTable.toLowerCase().startsWith("sqlite_") ||
        PROTECTED_TRIGGER_TABLES.has(writeTable.toLowerCase())
      ) {
        throw new Error(
          `Invalid v3 backup file: trigger "${expectedTriggerName}" must not mutate protected table "${writeTable}".`
        );
      }
    }

    tableRefRegex.lastIndex = 0;
    let refMatch;
    while ((refMatch = tableRefRegex.exec(stmt)) !== null) {
      const refTable = unquoteSqlIdentifier(refMatch[1]);
      if (refTable.toLowerCase().startsWith("sqlite_")) {
        throw new Error(
          `Invalid v3 backup file: trigger "${expectedTriggerName}" must not access SQLite system table "${refTable}".`
        );
      }
      if (allowedTableNames && !allowedTableNames.has(refTable)) {
        throw new Error(
          `Invalid v3 backup file: trigger "${expectedTriggerName}" references unauthorized table "${refTable}".`
        );
      }
    }
  }

  if (trustedTriggers !== null) {
    const trustedDdl =
      trustedTriggers && typeof trustedTriggers.get === "function"
        ? trustedTriggers.get(expectedTriggerName)
        : null;
    if (
      typeof trustedDdl !== "string" ||
      normalizeTriggerDdl(ddl) !== normalizeTriggerDdl(trustedDdl)
    ) {
      throw new Error(
        `Invalid v3 backup file: untrusted trigger "${expectedTriggerName}" is not registered in verified project schema/migrations.`
      );
    }
  }
}

function isPlainRowObject(val) {
  if (!val || typeof val !== "object" || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function isValidEncodedBlob(val) {
  if (!isPlainRowObject(val)) return false;
  const keys = Object.keys(val);
  if (keys.length !== 3) return false;
  if (val.__type !== "blob" || val.encoding !== "base64" || typeof val.data !== "string") {
    return false;
  }
  const clean = val.data.replace(/\s+/g, "");
  return clean.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(clean);
}

function isSupportedSqliteValue(val) {
  if (val === null) return true;
  if (typeof val === "string") return true;
  if (typeof val === "number") return Number.isFinite(val);
  if (typeof val === "boolean") return true;
  if (isValidEncodedBlob(val)) return true;
  return false;
}

export function validateBackupPayload(backup, options = {}) {
  const { requireSchemaMap = false, trustedTriggers = null } = options;
  if (!backup || typeof backup !== "object" || Array.isArray(backup)) {
    throw new Error("Invalid backup file: root must be a JSON object.");
  }

  const version = backup.version === undefined ? 2 : backup.version;
  if (!SUPPORTED_BACKUP_VERSIONS.has(version)) {
    throw new Error(
      `Unsupported backup format version "${String(version)}". Supported versions: 2, 3.`
    );
  }

  if (!backup.tables || typeof backup.tables !== "object" || Array.isArray(backup.tables)) {
    throw new Error("Invalid backup file: missing or invalid 'tables' object.");
  }

  for (const [tableName, rows] of Object.entries(backup.tables)) {
    if (!isValidIdentifier(tableName)) {
      throw new Error(`Invalid backup file: unsafe table name "${tableName}".`);
    }
    if (!Array.isArray(rows)) {
      throw new Error(`Invalid backup file: rows for table "${tableName}" must be an array.`);
    }
  }

  if (version === 3) {
    if (!backup.objects || typeof backup.objects !== "object" || Array.isArray(backup.objects)) {
      throw new Error("Invalid v3 backup file: missing 'objects' metadata.");
    }
    for (const kind of ["tables", "indexes", "triggers", "views"]) {
      if (!Array.isArray(backup.objects[kind])) {
        throw new Error(`Invalid v3 backup file: 'objects.${kind}' must be an array.`);
      }
      for (const obj of backup.objects[kind]) {
        if (
          !obj ||
          typeof obj !== "object" ||
          !isValidIdentifier(obj.name) ||
          typeof obj.sql !== "string" ||
          !obj.sql.trim()
        ) {
          throw new Error(`Invalid v3 backup file: malformed ${kind} DDL entry.`);
        }
      }
    }
    if (!backup.rowCounts || typeof backup.rowCounts !== "object" || Array.isArray(backup.rowCounts)) {
      throw new Error("Invalid v3 backup file: missing 'rowCounts' object.");
    }

    const hasSchemaMap = backup.schema !== undefined;
    if (requireSchemaMap && (!backup.schema || typeof backup.schema !== "object" || Array.isArray(backup.schema))) {
      throw new Error("Invalid v3 backup file: missing or invalid 'schema' object.");
    }
    if (hasSchemaMap) {
      if (!backup.schema || typeof backup.schema !== "object" || Array.isArray(backup.schema)) {
        throw new Error("Invalid v3 backup file: invalid 'schema' object.");
      }
      for (const [tableName, ddl] of Object.entries(backup.schema)) {
        if (!isValidIdentifier(tableName)) {
          throw new Error(`Invalid v3 backup file: unsafe table name "${tableName}" in 'schema'.`);
        }
        if (typeof ddl !== "string" || !ddl.trim()) {
          throw new Error(`Invalid v3 backup file: empty DDL for table "${tableName}" in 'schema'.`);
        }
      }
    }

    const objectTablesByName = new Map();
    for (const obj of backup.objects.tables) {
      if (objectTablesByName.has(obj.name)) {
        throw new Error(`Invalid v3 backup file: duplicate table "${obj.name}" in 'objects.tables'.`);
      }
      objectTablesByName.set(obj.name, obj.sql);
    }

    const schemaNames = hasSchemaMap ? new Set(Object.keys(backup.schema)) : null;
    const objectTableNames = new Set(objectTablesByName.keys());
    const dataTableNames = new Set(Object.keys(backup.tables));
    const rowCountNames = new Set(Object.keys(backup.rowCounts));

    for (const name of objectTableNames) {
      if (schemaNames) {
        if (!schemaNames.has(name)) {
          throw new Error(`Invalid v3 backup file: table "${name}" in 'objects.tables' is missing from 'schema'.`);
        }
        if (backup.schema[name].trim() !== objectTablesByName.get(name).trim()) {
          throw new Error(`Invalid v3 backup file: conflicting DDL between 'schema' and 'objects.tables' for table "${name}".`);
        }
      }
      if (!dataTableNames.has(name)) {
        throw new Error(`Invalid v3 backup file: missing data array in 'tables' for schema table "${name}".`);
      }
      if (!rowCountNames.has(name)) {
        throw new Error(`Invalid v3 backup file: missing 'rowCounts' entry for table "${name}".`);
      }
    }

    if (schemaNames) {
      for (const name of schemaNames) {
        if (!objectTableNames.has(name)) {
          throw new Error(`Invalid v3 backup file: table "${name}" in 'schema' is missing from 'objects.tables'.`);
        }
      }
    }

    for (const name of dataTableNames) {
      if (!objectTableNames.has(name)) {
        throw new Error(`Invalid v3 backup file: data table "${name}" has no matching DDL in 'objects.tables'.`);
      }
    }

    for (const name of rowCountNames) {
      if (!objectTableNames.has(name)) {
        throw new Error(`Invalid v3 backup file: orphan 'rowCounts' key "${name}" has no matching schema table.`);
      }
      const count = backup.rowCounts[name];
      if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0) {
        throw new Error(`Invalid v3 backup file: rowCount for table "${name}" must be a non-negative safe integer.`);
      }
      if (count !== backup.tables[name].length) {
        throw new Error(
          `Invalid v3 backup file: rowCount mismatch for table "${name}" (rowCounts=${count}, rows.length=${backup.tables[name].length}).`
        );
      }
    }

    const seenIndexNames = new Set();
    for (const idx of backup.objects.indexes) {
      if (seenIndexNames.has(idx.name)) {
        throw new Error(`Invalid v3 backup file: duplicate index "${idx.name}" in 'objects.indexes'.`);
      }
      seenIndexNames.add(idx.name);
      validateCreateIndexDdl(idx.sql, idx.name, objectTableNames);
    }

    const seenViewNames = new Set();
    for (const view of backup.objects.views) {
      if (seenViewNames.has(view.name)) {
        throw new Error(`Invalid v3 backup file: duplicate view "${view.name}" in 'objects.views'.`);
      }
      seenViewNames.add(view.name);
      validateCreateViewDdl(view.sql, view.name);
    }

    const seenTriggerNames = new Set();
    for (const trg of backup.objects.triggers) {
      if (seenTriggerNames.has(trg.name)) {
        throw new Error(`Invalid v3 backup file: duplicate trigger "${trg.name}" in 'objects.triggers'.`);
      }
      seenTriggerNames.add(trg.name);
      validateCreateTriggerDdl(trg.sql, trg.name, objectTableNames, { trustedTriggers });
    }

    // Strict per-table DDL and row validation
    for (const [tableName, sql] of objectTablesByName.entries()) {
      const ddlCols = parseCreateTableColumns(sql, tableName);
      const rows = backup.tables[tableName];
      let firstRowCols = null;

      for (let rowIdx = 0; rowIdx < rows.length; rowIdx++) {
        const row = rows[rowIdx];
        if (!isPlainRowObject(row)) {
          throw new Error(
            `Invalid v3 backup file: row ${rowIdx} in table "${tableName}" must be a plain object.`
          );
        }
        const rowKeys = Object.keys(row);
        if (rowKeys.length === 0) {
          throw new Error(
            `Invalid v3 backup file: row ${rowIdx} in table "${tableName}" must not be an empty object.`
          );
        }
        for (const col of rowKeys) {
          if (!isValidIdentifier(col)) {
            throw new Error(
              `Invalid v3 backup file: unsafe column name "${col}" in row ${rowIdx} of table "${tableName}".`
            );
          }
          if (!ddlCols.has(col)) {
            throw new Error(
              `Invalid v3 backup file: column "${col}" in row ${rowIdx} of table "${tableName}" is not declared in CREATE TABLE DDL.`
            );
          }
          if (!isSupportedSqliteValue(row[col])) {
            throw new Error(
              `Invalid v3 backup file: unsupported value for "${tableName}.${col}" at row ${rowIdx}.`
            );
          }
        }
        for (const ddlCol of ddlCols) {
          if (!Object.hasOwn(row, ddlCol)) {
            throw new Error(
              `Invalid v3 backup file: row ${rowIdx} in table "${tableName}" is missing DDL column "${ddlCol}".`
            );
          }
        }
        if (!firstRowCols) {
          firstRowCols = new Set(rowKeys);
        } else if (rowKeys.length !== firstRowCols.size || rowKeys.some((k) => !firstRowCols.has(k))) {
          throw new Error(
            `Invalid v3 backup file: row ${rowIdx} in table "${tableName}" has a different column set from row 0.`
          );
        }
      }
    }
    if (backup.sequences !== undefined) {
      if (!Array.isArray(backup.sequences)) {
        throw new Error("Invalid v3 backup file: 'sequences' must be an array.");
      }
      for (const s of backup.sequences) {
        if (
          !s ||
          typeof s !== "object" ||
          !isValidIdentifier(s.name) ||
          typeof s.seq !== "number" ||
          !Number.isInteger(s.seq) ||
          s.seq < 0
        ) {
          throw new Error("Invalid v3 backup file: malformed sqlite_sequence entry.");
        }
      }
    }
  }

  return { version };
}

/**
 * Sorts table names so referenced parent tables appear before child tables.
 * @param {string[]} tableNames
 * @param {Array<{ child: string, parent: string }>} fkEdges
 */
export function topoSortTables(tableNames, fkEdges) {
  const uniqueNames = Array.from(new Set(tableNames));
  const parentsOf = new Map(uniqueNames.map((t) => [t, new Set()]));

  for (const { child, parent } of fkEdges) {
    if (child && parent && child !== parent && parentsOf.has(child) && parentsOf.has(parent)) {
      parentsOf.get(child).add(parent);
    }
  }

  const ordered = [];
  const visited = new Set();
  const visiting = new Set();

  function visit(name) {
    if (visited.has(name)) return;
    if (visiting.has(name)) return; // cycle guard
    visiting.add(name);
    for (const parent of parentsOf.get(name) || []) {
      visit(parent);
    }
    visiting.delete(name);
    visited.add(name);
    ordered.push(name);
  }

  for (const name of uniqueNames) {
    visit(name);
  }

  return ordered;
}
