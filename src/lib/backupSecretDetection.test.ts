import { describe, expect, it } from "vitest";
import { scanBackupForSecrets } from "../../scripts/lib/backup-format.mjs";

describe("Backup Secret Detection (containsSecret)", () => {
  it("returns containsSecret=false when players.pin_code is empty, null, or whitespace only", () => {
    const backup = {
      version: 3,
      tables: {
        players: [
          { id: 1, username: "p1", pin_code: "" },
          { id: 2, username: "p2", pin_code: null },
          { id: 3, username: "p3", pin_code: "   " },
        ],
      },
    };

    const result = scanBackupForSecrets(backup);
    expect(result.containsSecret).toBe(false);
    expect(result.findings).toEqual([]);
  });

  it("treats plaintext players.pin_code as sensitive credential material without exposing its value", () => {
    const secretPlainPin = "987654-secret-pin";
    const backup = {
      version: 3,
      tables: {
        players: [{ id: 1, username: "p1", pin_code: secretPlainPin }],
      },
    };

    const result = scanBackupForSecrets(backup);
    expect(result.containsSecret).toBe(true);
    expect(result.findings).toEqual([
      {
        kind: "credential_column",
        table: "players",
        column: "pin_code",
        classification: "plaintext",
        count: 1,
      },
    ]);
    expect(JSON.stringify(result)).not.toContain(secretPlainPin);
  });

  it("treats salted scrypt$ players.pin_code hashes as sensitive credential material without exposing the hash", () => {
    const scryptHash =
      "scrypt$0123456789abcdef0123456789abcdef$fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";
    const backup = {
      version: 3,
      tables: {
        players: [
          { id: 1, username: "QA_MANAGER_363B", pin_code: scryptHash },
          { id: 2, username: "QA_PLAYER_363B", pin_code: scryptHash },
        ],
      },
    };

    const result = scanBackupForSecrets(backup);
    expect(result.containsSecret).toBe(true);
    expect(result.findings).toEqual([
      {
        kind: "credential_column",
        table: "players",
        column: "pin_code",
        classification: "scrypt_hash",
        count: 2,
      },
    ]);
    expect(JSON.stringify(result)).not.toContain(scryptHash);
    expect(JSON.stringify(result)).not.toContain("0123456789abcdef");
  });

  it("detects leaked runtime tokens/URLs without ever exposing the matched secret", () => {
    const fakeJwt = "eyJhbGciOiJFZERTQSJ9.eyJhIjoicm8ifQ.signature123456";
    const backup = {
      version: 3,
      tables: {
        team_settings: [{ id: 1, notes: `leaked:${fakeJwt}` }],
      },
    };

    const result = scanBackupForSecrets(backup, {
      forbiddenSecrets: [fakeJwt],
    });
    expect(result.containsSecret).toBe(true);
    expect(result.findings).toEqual([
      {
        kind: "runtime_secret_leak",
        classification: "forbidden_token_or_url",
        count: 1,
      },
    ]);
    expect(JSON.stringify(result)).not.toContain(fakeJwt);
  });
});
