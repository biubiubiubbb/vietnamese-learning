# AGENTS.md

面向中文母语者的越南语学习应用（河内音）。npm workspaces monorepo，Node >= 22.5。视觉规范见 `DESIGN.md`，改造方案与未决产品决策见 `docs/pstack-plan.md`。

## 目录

- `packages/shared`：静态课程内容、发音数据与类型，只放纯数据。
- `packages/mobile-contracts`：移动端 DTO 与 Leitner 纯函数，移动端契约的唯一定义处。
- `apps/api`：主后端（Express + `node:sqlite`），端口 8787，负责内容、客户账号、中后台、音频与翻译。
- `apps/web`：学习端 SPA，端口 5173。
- `apps/admin`：内容中后台 SPA，端口 5174。
- `apps/mobile-api`：移动端 API，端口 3001；与 `apps/api` 共用同一个 SQLite 文件（`DATA_DIR/app.db`）。
- `apps/mobile`：Expo 客户端。

## 改完必须验证

运行 `bash scripts/verify.sh`（或 `npm run verify`）。退出码 0 且最后一行 `VERIFY PASSED` 才算完成。它依次执行：

1. `npm run typecheck`
2. `npm test` 与 `node --test scripts/*.test.mjs`
3. `npm run build`（api、web、admin、mobile-api）
4. `node scripts/check-structure.mjs`
5. `node scripts/smoke-runtime.mjs`：用 dist 产物启动 api 与 mobile-api，发真实 HTTP 请求
6. `node scripts/smoke-web.mjs`：静态托管构建产物，用无头 Chrome 断言首页和 admin 登录页真实渲染

只跑 `npm run build` 或 typecheck 不够：生产跑的是 dist 产物，页面必须真实渲染。

## 硬约束（由 scripts/check-structure.mjs 检查）

- 禁止 `@ts-ignore`、`@ts-expect-error`、`@ts-nocheck`、`eslint-disable`、`as any`。
- `apps/web`、`apps/admin`、`apps/mobile` 与 `packages/*` 禁止 `any` 类型。
- `packages/*` 只能相对导入包内文件，不得依赖外部模块。
- 依赖白名单：`api` / `web` / `admin` 只能用 `@viet/shared`；`mobile` / `mobile-api` 只能用 `@viet/mobile-contracts`；禁止跨 app 相对导入。
- `apps/mobile-api` 必须从 `@viet/mobile-contracts/types` 导入 DTO，不得本地重抄契约接口。响应形状以 contracts 为准。
- `apps/web/src/content` 下除 `live.ts` 外只能是 `export * from '@viet/shared/...'`。
- Web、admin、mobile 代码禁止 `console.log/debug/info`。

## 其它约定

- `apps/api` 与 `apps/mobile-api` 的行数据目前是 `any`（`type Row = any`），SQL 列名没有编译期保护。改表或改列时同步检查查询，并在 `scripts/smoke-runtime.mjs` 补断言。
- 两个后端共用 SQLite：先启动 `api`（它负责建表与 seed），再启动 `mobile-api`。
- 测试：api 用 `node:test` 在测试内 spawn 真实服务；纯函数测试放在同目录 `*.test.mjs` / `*.test.ts`。
- 先减法后加法：能删或复用就不再叠兼容层；没有调用方的抽象直接删。
- 不轻易加依赖：先看 Node 内置能力或现有脚本能否覆盖。
- 跨模块改动在根目录 `decisions.tsv` 追加一行（列：`ts`、`phase`、`decision`、`why`、`evidence`、`result`），只追加不改写。
