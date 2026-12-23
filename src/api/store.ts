import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { redactSecrets } from '../agents/verifier.js';
import type { PatrolReport, PatrolRequest, PatrolRunStatus } from '../orchestrator/patrol.js';

export type StoredRunStatus = 'RUNNING' | 'INTERRUPTED' | 'CANCELLED' | PatrolRunStatus;
export type StoredRunStage = 'initializing' | 'running' | 'completed' | 'failed' | 'interrupted' | 'cancelled';

export interface StoredPatrolRun {
  runId: string;
  moduleId: string;
  status: StoredRunStatus;
  stage: StoredRunStage;
  createdAt: string;
  updatedAt: string;
  request?: Omit<PatrolRequest, 'runId'>;
  report?: PatrolReport;
  errorMessage?: string;
  checkpointJson?: string;
  lastHeartbeatAt?: string;
}

export class PatrolRunStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS patrol_runs (
        run_id TEXT PRIMARY KEY,
        module_id TEXT NOT NULL,
        status TEXT NOT NULL,
        stage TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        request_json TEXT,
        report_json TEXT,
        error_message TEXT,
        checkpoint_json TEXT,
        last_heartbeat_at TEXT
      );
    `);
    const cols = this.db.prepare(`PRAGMA table_info(patrol_runs)`).all() as Array<{ name: string }>;
    const names = new Set(cols.map((c) => c.name));
    if (!names.has('checkpoint_json')) {
      this.db.exec(`ALTER TABLE patrol_runs ADD COLUMN checkpoint_json TEXT`);
    }
    if (!names.has('last_heartbeat_at')) {
      this.db.exec(`ALTER TABLE patrol_runs ADD COLUMN last_heartbeat_at TEXT`);
    }
  }

  markInterruptedRuns(updatedAt = new Date().toISOString()): number {
    const stmt = this.db.prepare(`
      UPDATE patrol_runs
      SET status = 'INTERRUPTED',
          stage = 'interrupted',
          error_message = COALESCE(error_message, 'Server restarted while patrol run was in progress'),
          updated_at = ?
      WHERE status = 'RUNNING'
    `);
    const result = stmt.run(updatedAt);
    return Number(result.changes ?? 0);
  }

  createRun(entry: StoredPatrolRun): void {
    const stmt = this.db.prepare(`
      INSERT INTO patrol_runs (
        run_id, module_id, status, stage, created_at, updated_at, request_json, report_json, error_message
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      entry.runId,
      entry.moduleId,
      entry.status,
      entry.stage,
      entry.createdAt,
      entry.updatedAt,
      entry.request ? JSON.stringify(entry.request) : null,
      entry.report ? JSON.stringify(entry.report) : null,
      entry.errorMessage ? redactSecrets(entry.errorMessage) : null
    );
  }

  updateRun(
    runId: string,
    patch: {
      status: StoredRunStatus;
      stage: StoredRunStage;
      updatedAt: string;
      report?: PatrolReport;
      errorMessage?: string;
      checkpointJson?: string;
      lastHeartbeatAt?: string;
    }
  ): void {
    const stmt = this.db.prepare(`
      UPDATE patrol_runs
      SET status = ?,
          stage = ?,
          updated_at = ?,
          report_json = COALESCE(?, report_json),
          error_message = COALESCE(?, error_message),
          checkpoint_json = COALESCE(?, checkpoint_json),
          last_heartbeat_at = COALESCE(?, last_heartbeat_at)
      WHERE run_id = ?
    `);
    stmt.run(
      patch.status,
      patch.stage,
      patch.updatedAt,
      patch.report ? JSON.stringify(patch.report) : null,
      patch.errorMessage ? redactSecrets(patch.errorMessage) : null,
      patch.checkpointJson ?? null,
      patch.lastHeartbeatAt ?? null,
      runId
    );
  }

  private mapRow(row: Record<string, unknown>): StoredPatrolRun {
    const requestJson = typeof row.request_json === 'string' ? row.request_json : null;
    const reportJson = typeof row.report_json === 'string' ? row.report_json : null;
    const errorMessage = typeof row.error_message === 'string' ? row.error_message : undefined;
    const checkpointJson = typeof row.checkpoint_json === 'string' ? row.checkpoint_json : undefined;
    const lastHeartbeatAt = typeof row.last_heartbeat_at === 'string' ? row.last_heartbeat_at : undefined;
    return {
      runId: String(row.run_id),
      moduleId: String(row.module_id),
      status: String(row.status) as StoredRunStatus,
      stage: String(row.stage) as StoredRunStage,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      ...(requestJson ? { request: JSON.parse(requestJson) as Omit<PatrolRequest, 'runId'> } : {}),
      ...(reportJson ? { report: JSON.parse(reportJson) as PatrolReport } : {}),
      ...(errorMessage ? { errorMessage } : {}),
      ...(checkpointJson ? { checkpointJson } : {}),
      ...(lastHeartbeatAt ? { lastHeartbeatAt } : {}),
    };
  }

  getRun(runId: string): StoredPatrolRun | null {
    const stmt = this.db.prepare(`SELECT * FROM patrol_runs WHERE run_id = ?`);
    const row = stmt.get(runId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  listRuns(): StoredPatrolRun[] {
    const stmt = this.db.prepare(`SELECT * FROM patrol_runs ORDER BY created_at DESC`);
    const rows = stmt.all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapRow(r));
  }

  hasRun(runId: string): boolean {
    const stmt = this.db.prepare(`SELECT 1 FROM patrol_runs WHERE run_id = ?`);
    return stmt.get(runId) !== undefined;
  }

  close(): void {
    this.db.close();
  }
}
