import { canonicalJson, sha256Hex } from "./canonical";
import type { V3CombatMigrationPreview } from "./migrationPreview";

export interface MigrationStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CombatV4StagedArchive {
  readonly format: "eldoria-combat-migration";
  readonly archiveVersion: 1;
  readonly sourceSchemaVersion: 3;
  readonly targetSchemaVersion: 4;
  readonly migrationId: string;
  readonly sourcePayloadHash: string;
  readonly projectionHash: string;
  /** Canonical projection encodes every BigInt as its exact decimal string. */
  readonly projectionCanonicalJson: string;
  readonly legacyBackupKey: string;
  readonly activeSaveKey: string;
  readonly activation: "staged_not_active";
}

export interface StageMigrationResult {
  readonly status: "staged" | "already_staged";
  readonly archiveKey: string;
  readonly backupKey: string;
  readonly migrationId: string;
  readonly sourcePayloadHash: string;
  readonly activeSaveUnchanged: true;
}

function assertStorage(storage: MigrationStorageLike): void {
  if (!storage || typeof storage.getItem !== "function"
    || typeof storage.setItem !== "function" || typeof storage.removeItem !== "function") {
    throw new TypeError("A Storage-compatible adapter is required.");
  }
}

/**
 * G3: stage a ready v3->v4 combat projection as a sidecar archive.
 *
 * The live v3 key is never overwritten or deleted. The exact original payload is
 * copied to a verified backup key before the v4 archive is written. Activation
 * remains a separate G4 operation after manual QA and consumer integration.
 */
export function stageV3CombatMigration(
  rawV3Payload: string,
  activeSaveKey: string,
  preview: V3CombatMigrationPreview,
  storage: MigrationStorageLike,
): StageMigrationResult {
  assertStorage(storage);
  if (!activeSaveKey.trim()) throw new Error("Active save key must not be empty.");
  if (preview.status !== "ready_for_approval" || !preview.readyForApproval || !preview.projection) {
    throw new Error("Migration preview is blocked or has no complete projection.");
  }
  if (preview.sourceSchemaVersion !== 3 || preview.targetSchemaVersion !== 4
    || preview.actualMigrationApplied !== false || preview.requiresExplicitG3Approval !== true) {
    throw new Error("Migration preview does not match the approved v3->v4 contract.");
  }

  const actualHash = sha256Hex(rawV3Payload);
  if (actualHash !== preview.sourcePayloadHash
    || actualHash !== preview.projection.sourcePayloadHash
    || preview.migrationId !== preview.projection.migrationId) {
    throw new Error("Source payload or migration identity changed after preview; rerun preview.");
  }

  const activePayload = storage.getItem(activeSaveKey);
  if (activePayload === null) throw new Error("Active v3 save no longer exists.");
  if (activePayload !== rawV3Payload) {
    throw new Error("Active v3 save changed after preview; refusing to stage stale migration.");
  }

  const backupKey = `${activeSaveKey}:v3-backup:${preview.migrationId}`;
  const archiveKey = `${activeSaveKey}:v4-stage:${preview.migrationId}`;
  const projectionCanonicalJson = canonicalJson(preview.projection);
  const archive: CombatV4StagedArchive = {
    format: "eldoria-combat-migration",
    archiveVersion: 1,
    sourceSchemaVersion: 3,
    targetSchemaVersion: 4,
    migrationId: preview.migrationId,
    sourcePayloadHash: actualHash,
    projectionHash: sha256Hex(projectionCanonicalJson),
    projectionCanonicalJson,
    legacyBackupKey: backupKey,
    activeSaveKey,
    activation: "staged_not_active",
  };
  const serializedArchive = JSON.stringify(archive);

  const existingBackup = storage.getItem(backupKey);
  if (existingBackup !== null && existingBackup !== rawV3Payload) {
    throw new Error("A conflicting legacy backup already exists; refusing to overwrite it.");
  }
  if (existingBackup === null) {
    storage.setItem(backupKey, rawV3Payload);
    if (storage.getItem(backupKey) !== rawV3Payload) {
      throw new Error("Legacy backup verification failed; active save was not changed.");
    }
  }

  const existingArchive = storage.getItem(archiveKey);
  if (existingArchive !== null) {
    if (existingArchive !== serializedArchive) {
      throw new Error("A conflicting migration archive already exists; refusing to overwrite it.");
    }
    if (storage.getItem(activeSaveKey) !== rawV3Payload) {
      throw new Error("Active v3 save changed during idempotency verification.");
    }
    return {
      status: "already_staged",
      archiveKey,
      backupKey,
      migrationId: preview.migrationId,
      sourcePayloadHash: actualHash,
      activeSaveUnchanged: true,
    };
  }

  try {
    storage.setItem(archiveKey, serializedArchive);
    const storedArchive = storage.getItem(archiveKey);
    if (storedArchive !== serializedArchive) {
      throw new Error("Staged v4 archive read-after-write verification failed.");
    }
    const parsed = JSON.parse(storedArchive) as CombatV4StagedArchive;
    if (parsed.format !== "eldoria-combat-migration"
      || parsed.migrationId !== preview.migrationId
      || parsed.sourcePayloadHash !== actualHash
      || parsed.projectionHash !== sha256Hex(parsed.projectionCanonicalJson)
      || parsed.activation !== "staged_not_active") {
      throw new Error("Staged v4 archive integrity verification failed.");
    }
    if (storage.getItem(backupKey) !== rawV3Payload
      || storage.getItem(activeSaveKey) !== rawV3Payload) {
      throw new Error("Legacy backup or active v3 save changed during staging.");
    }
  } catch (error) {
    if (storage.getItem(archiveKey) === serializedArchive) storage.removeItem(archiveKey);
    throw error;
  }

  return {
    status: "staged",
    archiveKey,
    backupKey,
    migrationId: preview.migrationId,
    sourcePayloadHash: actualHash,
    activeSaveUnchanged: true,
  };
}

/** Removes only a staged sidecar; the active v3 save and verified backup are retained. */
export function discardStagedCombatMigration(
  activeSaveKey: string,
  migrationId: string,
  storage: MigrationStorageLike,
): void {
  assertStorage(storage);
  if (!activeSaveKey.trim() || !/^[0-9a-f]{64}$/.test(migrationId)) {
    throw new Error("Invalid save key or migration ID.");
  }
  storage.removeItem(`${activeSaveKey}:v4-stage:${migrationId}`);
}
