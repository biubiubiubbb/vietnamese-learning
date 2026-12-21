import { DatabaseSync } from 'node:sqlite';

export interface DbResult {
  changes: number;
  lastInsertRowid: number | bigint;
}

export interface DbStatement {
  run(...params: unknown[]): DbResult;
  get<T = unknown>(...params: unknown[]): T | undefined;
  all<T = unknown>(...params: unknown[]): T[];
}

export interface DbClient {
  prepare(sql: string): DbStatement;
  exec(sql: string): void;
  close(): void;
}

export interface DbClientOptions {
  /** 只读打开（数据库体检脚本用）。 */
  readOnly?: boolean;
  /** 写锁等待毫秒数（PRAGMA busy_timeout），默认 5000。 */
  busyTimeoutMs?: number;
}

/** 默认写锁等待毫秒数：并发写同一文件时排队等待而不是立刻 SQLITE_BUSY。 */
export const DEFAULT_BUSY_TIMEOUT_MS = 5000;

/**
 * 打开 SQLite 文件并返回最小 DbClient；查询结果默认 unknown，读取后必须经 rows.ts 解析。
 *
 * busy_timeout 必须在任何读写之前设置：api 与 mobile-api 共用同一个 SQLite 文件，两个进程
 * 启动时都会执行建表 SQL，busy_timeout 默认是 0（遇到别人持有写锁立刻 SQLITE_BUSY 而不是等待），
 * 并发启动就成了谁先拿到锁谁赢的竞态。
 */
export function createDbClient(databasePath: string, options: DbClientOptions = {}): DbClient {
  const busyTimeoutMs = options.busyTimeoutMs ?? DEFAULT_BUSY_TIMEOUT_MS;
  const db = options.readOnly
    ? new DatabaseSync(databasePath, { readOnly: true })
    : new DatabaseSync(databasePath);
  db.exec(`PRAGMA busy_timeout = ${busyTimeoutMs};`);
  return db as unknown as DbClient;
}

/** 当前毫秒时间戳。 */
export function now(): number {
  return Date.now();
}
