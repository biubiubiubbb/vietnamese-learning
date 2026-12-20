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
}

/** 打开 SQLite 文件并返回最小 DbClient；查询结果默认 unknown，读取后必须经 rows.ts 解析。 */
export function createDbClient(databasePath: string): DbClient {
  return new DatabaseSync(databasePath) as unknown as DbClient;
}

/** 当前毫秒时间戳。 */
export function now(): number {
  return Date.now();
}
