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

/**
 * Parses column names from a SQLite CREATE TABLE DDL statement and verifies
 * that the declared table name matches expectedTableName.
 * @param {string} ddl
 * @param {string} expectedTableName
 * @returns {Set<string>}
 */
export function parseCreateTableColumns(ddl, expectedTableName) {
  if (typeof ddl !== "string" || !ddl.trim()) {
    throw new Error(`Invalid v3 backup file: empty DDL for table "${expectedTableName}".`);
  }

  const headerMatch = ddl
    .trim()
    .match(
      /^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?("(?:[^"]|"")+"|`(?:[^`]|``)+`|\[[^\]]+\]|[a-zA-Z_][a-zA-Z0-9_]*)\s*\(/i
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

  const openIdx = ddl.indexOf("(");
  let depth = 0;
  let closeIdx = -1;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inBracket = false;

  for (let i = openIdx; i < ddl.length; i++) {
    const ch = ddl[i];
    const next = ddl[i + 1];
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
      if (depth === 0) {
        closeIdx = i;
        break;
      }
    }
  }

  if (closeIdx === -1) {
    throw new Error(
      `Invalid v3 backup file: malformed parentheses in CREATE TABLE DDL for "${expectedTableName}".`
    );
  }

  const body = ddl.slice(openIdx + 1, closeIdx);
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
  const { requireSchemaMap = false } = options;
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
