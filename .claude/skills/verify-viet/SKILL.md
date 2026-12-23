---
name: verify-viet
description: 验证越语学堂（vietnamese-learning）的改动时使用：查功能对应的验证入口、跑单条检查或完整 bash scripts/verify.sh、起停本地服务、只读体检数据库、跑部署前置检查，以及常见故障该跑哪条命令。
---

# verify-viet：越语学堂本地验证技能

## 什么时候用

- 改完代码要验证（单条检查或完整 `bash scripts/verify.sh`）。
- 要回答「这个功能怎么验证」：先查 `docs/feature-map/README.md`，再打开对应功能页的「验证入口」。
- 需要本地起服务复现页面或发真实 HTTP 请求。
- 怀疑数据库有脏数据、或部署前要确认环境变量与构建产物。

## 30 秒速查

| 目的 | 命令 |
| --- | --- |
| 全部验证 | `bash scripts/verify.sh`（最后一行必须是 `VERIFY PASSED`） |
| 环境自检（依赖、端口、构建产物新鲜度） | `node scripts/control-viet.mjs doctor` |
| 起/停本地 api 与 web | `node scripts/control-viet.mjs up` / `node scripts/control-viet.mjs down` |
| 服务状态 | `node scripts/control-viet.mjs status` |
| 单独跑 smoke | `node scripts/control-viet.mjs smoke runtime` 或 `node scripts/control-viet.mjs smoke web` |
| 页面级 smoke（web 交互 / 移动端） | `node scripts/smoke-pages.mjs` / `node scripts/smoke-mobile-web.mjs`（需先 `npm run build`，移动端会自动 `expo export`） |
| 只读体检数据库 | `node scripts/control-viet.mjs db`（等价 `node scripts/check-db.mjs`） |
| 部署前置检查 | `node scripts/preflight.mjs`（开发模式加 `--mode=dev`） |
| 结构检查 | `node scripts/check-structure.mjs` |
| 功能地图覆盖率 | `node scripts/feature-map-coverage.mjs` |

## 起本地服务

端口约定（`AGENTS.md`）：

| 服务 | 端口 | 启动命令 | 说明 |
| --- | --- | --- | --- |
| api | 8787 | `npm run dev:api` | Express + `node:sqlite`，负责建表与 seed |
| web | 5173 | `npm run dev:web` | 学习端 Vite SPA |
| admin | 5174 | `npm run dev:admin` | 内容中后台 Vite SPA（hash 路由 `/#/admin/login`） |
| mobile-api | 3001 | `npm run dev -w @viet/mobile-api` | 移动端 API，与 api 共用同一 SQLite |

- 推荐用 `node scripts/control-viet.mjs up` 后台起 api + web（只起这两个，日志写 `.viet/logs/<service>.log`，pid 写 `.viet/run/<service>.pid`）；`down` 停止；`status` 看状态。
- 两个后端共用 `DATA_DIR/app.db`（默认 `apps/api/data/app.db`）：**先启动 api 再启动 mobile-api**，否则 mobile-api 可能找不到表。
- mobile-api 生产模式必须设置 `JWT_SECRET`；开发默认 `mobile-dev-secret`。`CORS_ORIGINS` 默认只放行本机 5173 / 5174 / 8081。
- 不要开可见终端标签，用后台进程/`control-viet.mjs` 管理。

## 单条检查

- 类型检查：`npm run typecheck`（全 workspace）或 `npm run typecheck -w @viet/api`。
- 单 workspace 单测：`npm test -w @viet/api`、`npm test -w @viet/mobile-api`、`npm test -w @viet/web`、`npm test -w @viet/shared`、`npm test -w @viet/mobile-contracts`。
- 脚本测试：`node --test scripts/*.test.mjs`（覆盖 check-structure / check-db / preflight / control-viet 等）。
- 生产构建：`npm run build`（api、web、admin、mobile-api）；smoke 跑的是 dist 产物，改完代码必须先 build。
- runtime smoke：`node scripts/smoke-runtime.mjs`（或 `node scripts/control-viet.mjs smoke runtime`）——需先 `npm run build`，会起临时 api + mobile-api 发真实 HTTP。
- web smoke：`node scripts/smoke-web.mjs`（或 `node scripts/control-viet.mjs smoke web`）——需先 `npm run build` 且本机有 Chrome（可用 `CHROME_BIN` 指定）。
- 结构检查：`node scripts/check-structure.mjs`。
- 功能地图覆盖率：`node scripts/feature-map-coverage.mjs`。

## 完整 verify

在仓库根目录运行：

```sh
bash scripts/verify.sh
```

依次执行：typecheck → `npm test` + `node --test scripts/*.test.mjs` → build → `preflight.mjs --mode=dev` → 存在数据库时只读 `check-db.mjs` → `check-structure.mjs` → 功能地图覆盖率 → `smoke-runtime.mjs` → `smoke-web.mjs`。退出码 0 且最后一行 `VERIFY PASSED` 才算通过。

## 查数据库

- `node scripts/check-db.mjs [数据库路径]`：只读扫描，逐表输出行数、非法行清单，结论 `DB CHECK PASSED` / `DB CHECK FAILED`，退出码 0 / 1（路径非法退 2）。
- 默认先做**结构校验**：用源码建表 SQL 推导每张表的必需列，对真实库逐表 SELECT 这些列——旧库缺列（例如 `users.display_name`）即使该表 0 行也会报 `DB CHECK FAILED（结构问题 N 处）` 并退出 1；缺列是致命项，缺表只列出并跳过（允许部分库）。`--skip-schema-check` 可退回只逐行扫。
- 默认先复制数据库（含 `-wal`/`-shm`）到临时副本再打开，不改源库；`--in-place` 直接只读打开原库；也可用 `VIET_DB_PATH` 指定路径。
- `node scripts/control-viet.mjs db` 是同一脚本的代理，参数会透传。
- 结论写进 `docs/pstack-plan.md` 与 `decisions.tsv`；不要用写库工具去「修」脏行，先定位写入边界。

## 查部署前置

- `node scripts/preflight.mjs`：默认按生产标准检查 `NODE_ENV`、`JWT_SECRET`（不能缺、不能是 `mobile-dev-secret`）、`ADMIN_PASSWORD`（缺会提示弱默认 `admin123`）、`CORS_ORIGINS`、三个 `MOBILE_*_LIMIT_PER_HOUR`、数据库文件、4 个构建产物；逐项 `[PASS]` / `[FAIL]` / `[WARN]`，最后一行 `PREFLIGHT PASSED` / `PREFLIGHT FAILED`。
- `node scripts/preflight.mjs --mode=dev`：开发模式，生产项缺失只降级 WARN（verify 用这条）；显式非法值仍 FAIL。

## 常见故障对照

| 现象 | 先跑哪条 | 说明 |
| --- | --- | --- |
| 不知道环境哪里坏了 | `node scripts/control-viet.mjs doctor` | 缺依赖 `npm install`；缺/过期产物 `npm run build`；端口占用 `control-viet.mjs down` 或换端口 |
| smoke 报缺少构建产物 | `npm run build` | smoke 启动的是 `dist`，不是 `src` |
| smoke-web 找不到 Chrome | `echo $CHROME_BIN` / 设 `CHROME_BIN` | 无头 Chrome 路径可显式指定 |
| 页面/接口数据不对但代码看着没错 | `node scripts/check-db.mjs` | 查真实库非法行，先排除脏数据 |
| 接口返回 500 且日志是 RowParseError | `node scripts/check-db.mjs` | 行解析严格校验字段/枚举/JSON，不回退 |
| 接口 500 且日志是 `no such column` / 注册或登录全挂 | `node scripts/check-db.mjs` | 旧库缺列，结构校验会直接点名缺哪张表的哪列；补列走 `migrate-accounts.mjs`（先在副本演练） |
| mobile-api 起不来或 502 | `node scripts/control-viet.mjs status`；检查 `JWT_SECRET` | 生产缺 `JWT_SECRET` 会直接退出；先起 api 再起 mobile-api |
| admin 登录 401 | `node scripts/preflight.mjs` | `ADMIN_PASSWORD` 只在首次建账号生效，默认弱密码仅限开发 |
| 改完结构检查报红 | `node scripts/check-structure.mjs` | 按报错文件的规则名修，不要加压制注释 |
| 功能地图被改坏 | `node scripts/check-structure.mjs` | `docs/feature-map/` 每页必须有「验证入口」且引用路径真实存在 |
| 想看某个功能怎么验证 | `docs/feature-map/README.md` | 表格定位页面，再跑该页验证入口 |

## 相关文件

- 功能地图：`docs/feature-map/README.md`
- 验证总入口：`scripts/verify.sh`
- 控制台：`scripts/control-viet.mjs`（测试 `scripts/control-viet.test.mjs`）
- 数据库体检：`scripts/check-db.mjs`；部署前置：`scripts/preflight.mjs`；结构检查：`scripts/check-structure.mjs`
- 改造方案与决策：`docs/pstack-plan.md`、`decisions.tsv`、`AGENTS.md`
