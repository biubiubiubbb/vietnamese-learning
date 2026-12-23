# AGENTS.md

面向中文母语者的越南语学习应用（河内音）。npm workspaces monorepo，Node >= 22.18（CI 固定 Node 24；本机可用 24 / 26）。视觉规范见 `DESIGN.md`，改造方案与未决产品决策见 `docs/pstack-plan.md`。

## 目录

- `packages/shared`：静态课程内容、发音数据与类型，以及跨端共用的纯函数（Leitner 间隔、判分）；只放纯数据与纯函数。
- `packages/mobile-contracts`：移动端 DTO 与 Leitner 适配层，移动端契约的唯一定义处。
- `apps/api`：主后端（Express + `node:sqlite`），端口 8787，负责内容、客户账号、中后台、音频与翻译。
- `apps/web`：学习端 SPA，端口 5173。
- `apps/admin`：内容中后台 SPA，端口 5174。
- `apps/mobile-api`：移动端 API，端口 3001；与 `apps/api` 共用同一个 SQLite 文件（`DATA_DIR/app.db`）与同一套账号/进度表。
- `apps/mobile`：Expo 客户端。

## 改完必须验证

运行 `bash scripts/verify.sh`（或 `npm run verify`）。退出码 0 且最后一行 `VERIFY PASSED` 才算完成。它依次执行：

1. `npm run typecheck`
2. `npm test` 与 `node --test scripts/*.test.mjs`
3. `npm run build`（api、web、admin、mobile-api）
4. `node scripts/preflight.mjs --mode=dev`：开发模式轻量部署前置检查（生产变量缺失只提示；显式非法值仍失败）
5. `node scripts/check-db.mjs`：设置了 `VIET_DB_PATH` 或存在 `apps/api/data/app.db` 时只读体检数据库（含真实库缺列的结构校验）
6. `node scripts/check-structure.mjs`
7. `node scripts/check-db-schema.mjs`：临时库重建 schema 并比对 `packages/shared/src/server/db-schema.ts`，改了表结构没重新生成就报红
8. `node scripts/feature-map-coverage.mjs`：输出功能地图自动验证覆盖率（有可执行验证入口的功能页数）
9. `node scripts/smoke-runtime.mjs`：用 dist 产物启动 api 与 mobile-api，发真实 HTTP 请求
10. `node scripts/smoke-web.mjs`：静态托管构建产物，用无头 Chrome 断言首页和 admin 登录页真实渲染
11. `node scripts/smoke-pages.mjs`：无头 Chrome 交互式页面断言（`/practice` 五种题型、`/vocabulary`、课次练习、`/pronunciation`）
12. `node scripts/smoke-mobile-web.mjs`：Expo web 导出 + 无头 Chrome 驱动移动端页面流程（登录/注册、首页、学习地图、课次、复习、我的）

只跑 `npm run build` 或 typecheck 不够：生产跑的是 dist 产物，页面必须真实渲染。

按功能查验证入口见 `docs/feature-map/README.md`；本地起停服务、单条检查、数据库体检与常见故障排查见 `.claude/skills/verify-viet/SKILL.md` 与 `node scripts/control-viet.mjs --help`。

## 会话隔离（硬规则）

每个 AI 会话开始工作前，**必须**先用 `node scripts/session-start.mjs <任务名>` 开一个独立 git worktree（分支 `session/<slug>`，目录 `<repo父目录>/workspaces/<repo名>/<slug>`），在新 worktree 里改代码、跑 `bash scripts/verify.sh`。主工作区的 `main` 只用于合并与干净的只读查看，**禁止**在共享主检出上边改边跑全量验证。

- 这是结构性强制，不是口头约定：`bash scripts/verify.sh` 第一步跑 `node scripts/session-guard.mjs`，检测到「在 main 分支且工作区有未提交改动」会直接 FAIL 并提示开独立会话；`scripts/check-structure.mjs` 的 `session-isolation-enforced` 规则保证守卫已接入、四个 session 脚本齐备。
- 主检出 main 干净时跑验证是允许的（主人只读验证）；带脏改动跑验证才 FAIL。CI 的 checkout 是 detached HEAD，本就不触发守卫，CI workflow 里显式设了 `VIET_ALLOW_SHARED_MAIN=1` 表明豁免。主人确需在主检出临时验证时也可显式 `VIET_ALLOW_SHARED_MAIN=1 bash scripts/verify.sh`。
- `session-start.mjs` 用法：`--base origin/main` 换基线、`--agent claude` 创建后后台启动 claude（日志落 `<worktree>/.session-claude.log`）、`--install` 让脚本代劳 `npm install`（默认跳过只打印提示）、`--dry-run` 只打印将执行的命令。检测到 Orca CLI 可用时会额外打印等价的 `orca worktree create ...` 推荐命令（Orca 接管会话管理与端口归属）。
- 查看所有会话 worktree：`node scripts/session-list.mjs`（路径、分支、HEAD、是否脏、最后提交时间、是否已并入 main）。
- 清理：`node scripts/session-clean.mjs`（默认 dry-run，`--apply` 才真删）只删「已合并进 main 且工作区干净」的 session worktree，其余一律跳过并说明原因；不会删当前所在的 worktree。
- 同名 worktree/分支已存在时 `session-start.mjs` 会报错并提示如何复用，不会静默复用。

## 部署前检查

- `node scripts/preflight.mjs`：按生产标准检查 `JWT_SECRET`（必须存在且不是 `mobile-dev-secret`）、`ADMIN_PASSWORD`（未设置会明确报弱默认 `admin123`）、`CORS_ORIGINS`（未设置会列出默认只放行的本机来源）、`MOBILE_*_LIMIT_PER_HOUR`（必须为正整数）、数据库文件与构建产物。逐项输出 `[PASS]` / `[FAIL]` / `[WARN]`，最后一行 `PREFLIGHT PASSED` 或 `PREFLIGHT FAILED`，有 FAIL 时退出码非 0。
- `node scripts/check-db.mjs [数据库路径]`（也可用 `VIET_DB_PATH`）：只读扫描真实数据库，先用源码建表 SQL 推导必需列做结构校验（旧库缺列即使该表 0 行也报 `DB CHECK FAILED（结构问题 N 处）`，缺表只列出并跳过），再用 `rows.ts` 解析器逐表输出行数与非法行，结论 `DB CHECK PASSED` / `DB CHECK FAILED`。默认先复制数据库（含 `-wal`/`-shm`）到临时副本再以 `readOnly` 打开，不改写源库；`--in-place` 直接以只读打开原库；`--skip-schema-check` 只逐行扫。部署前必须对目标库跑一次。

## 硬约束（由 scripts/check-structure.mjs 检查）

- 禁止 `@ts-ignore`、`@ts-expect-error`、`@ts-nocheck`、`eslint-disable`、`as any`。
- 所有 `apps/*/src`、`apps/*/app` 与 `packages/*/src` 禁止 `any` 类型。
- 数据库查询返回 `unknown`，读取行数据必须经 `apps/api/src/rows.ts` 或 `apps/mobile-api/src/rows.ts` 的解析器转成行类型；字段缺失、类型不符或枚举越界会抛错（接口返回 500），不要用回退值静默继续。后台写入接口在边界校验枚举与 JSON 字段。
- 数据库列名的唯一事实来源是生成的 `packages/shared/src/server/db-schema.ts`（由 `node scripts/gen-db-types.mjs` 从 `apps/api/src/db.ts` 与 `apps/mobile-api/src/db.ts` 的建表 SQL 建临时库推导，覆盖全部表含统一账号与进度表）；`rows.ts` 的表行类型必须从它派生（别名 / `Pick` / `Omit`），不得手抄列名。改表或改列后先改 `db.ts` 的建表 SQL，再运行 `node scripts/gen-db-types.mjs` 重新生成并提交；`node scripts/check-db-schema.mjs` 会在 verify 中检查两者一致。
- `packages/*` 只能相对导入包内文件，不得依赖外部模块；例外：`packages/mobile-contracts` 可定向引用 `@viet/shared/leitner`；`packages/shared/src/server/` 下的后端专用模块可引用 `node:` 内置模块（不得从 shared 主入口再导出，避免进入前端 bundle）。
- Leitner 五盒间隔只允许在 `packages/shared/src/leitner.ts` 定义（`@viet/shared/leitner`），其余包不得自建间隔常量表或同名函数，一律导入调用；盒子晋级/降级与间隔计算都走 `nextLeitnerBox` / `leitnerIntervalDays` / `leitnerDueAt`。
- 密码哈希只允许在 `packages/shared/src/server/password.ts` 实现（`@viet/shared/server/password`）：新写入格式 `scrypt$v1$<salt>$<hash>`，校验同时兼容旧格式 `salt:hash` 与 `scrypt$salt$hash`。哈希格式解析只在 `parsePasswordHash` 边界做一次并返回 `ParsedPasswordHash`，内部逻辑只信任该类型；其余包不得自建 `hashPassword` / `verifyPassword` 或 scrypt 实现。
- 数据库客户端与共享工具只允许在 `packages/shared/src/server/db.ts` 定义（`@viet/shared/server/db`）：`DbClient` / `DbStatement` / `DbResult`、`createDbClient`、`now`、`jsonParse`（当前无 jsonParse 调用）。各 app 的 `db.ts` 只保留路径解析、建表 SQL 并导出 `db`；其余包不得自建这些类型/函数或直接 `new DatabaseSync`。
- 打开 SQLite 只能用 `createDbClient`（`@viet/shared/server/db`）：它会在连接打开后、任何读写之前执行 `PRAGMA busy_timeout`（默认 5000ms），并发的另一个进程持有写锁时排队等待而不是立刻 `database is locked`。`apps/`、`packages/`、`scripts/` 里直接 `new DatabaseSync` 或 `import ... from 'node:sqlite'` 会被结构规则 `db-client-single-source` 报红（唯一例外是 `packages/shared/src/server/db.ts` 本身）。
- 判分逻辑只允许在 `packages/shared/src/quiz.ts` 定义（`@viet/shared/quiz`）：`normalizeAnswer`、`stripTones`、`checkFill`、`checkAnswer`、`evaluateAnswer`；web 与 mobile 共用同一份判分，不得各写一套。`exact` 模式保留声调严格比对，`toneless` 模式接受用户输入不带声调。
- 账号与进度只有一套表：`users`、`user_sessions`（Web Cookie 会话）、`user_refresh_tokens`（移动端 refresh token）、`user_lesson_completions`、`user_scores`、`user_cards`；旧的 `mobile_users` / `mobile_*` 表已废弃，源码里再出现旧表名会被结构检查报红。
- Web 练习链路（`apps/web/src/pages/PracticePage.tsx`、`apps/web/src/pages/LessonPracticePage.tsx`、`apps/web/src/components/SentencePractice.tsx`）只能经 `apps/web/src/lib/useLiveContent.ts` 从 `/api/content` 实时读取内容，不得引用静态内容模块（`../content/vocab` / `sentences` / `curriculum` 或 `@viet/shared/...`）；加载中、接口失败与空题库都要有明确提示，不得静默回退静态常量。其余 Web 页面仍读启动时 `hydrateContent()` 写入的同一份内容绑定（那边保留静态兜底）。
- 依赖白名单：`api` / `web` / `admin` 只能用 `@viet/shared`；`mobile` 可用 `@viet/mobile-contracts` 与 `@viet/shared`；`mobile-api` 可用 `@viet/mobile-contracts` 与 `@viet/shared`；禁止跨 app 相对导入。
- `apps/mobile-api` 必须从 `@viet/mobile-contracts/types` 导入 DTO，不得本地重抄契约接口。响应形状以 contracts 为准。
- `apps/web/src/content` 下除 `live.ts` 外只能是 `export * from '@viet/shared/...'`。
- `docs/feature-map/` 每个功能页必须包含 `## 验证入口` 小节，引用的脚本/文件路径必须真实存在，`README.md` 总入口必须在；新增或改动功能时同步对应功能页，并在「验证入口」第一行标记 `自动验证：有` 或 `自动验证：无`。
- 移动端禁止使用 react-native 的 `Alert`（RN Web 0.21 的 `Alert.alert` 是空实现，点了没反应）；确认/提示弹窗统一用 `apps/mobile/src/components/ConfirmDialog.tsx`（自绘 `Modal`，卡片 `testID="confirm-dialog"`）。
- Web、admin、mobile 代码禁止 `console.log/debug/info`。

## 环境变量

- `JWT_SECRET`（mobile-api）：`NODE_ENV=production` 时必须设置，未设置启动直接退出；开发环境回退到开发默认密钥并告警。
- `CORS_ORIGINS`（逗号分隔）：mobile-api 缺省只允许已登记的本机前端来源 `http://localhost:5173`、`http://localhost:5174`、`http://localhost:8081` 及对应 `127.0.0.1` 地址，需要其他来源时显式配置该变量。
- `MOBILE_REGISTER_LIMIT_PER_HOUR`（默认 10）、`MOBILE_LOGIN_LIMIT_PER_HOUR`（默认 30）、`MOBILE_REFRESH_LIMIT_PER_HOUR`（默认 60）：mobile-api 按 IP 的每小时额度，非法值回退默认。计数保存在进程内存里，多实例部署需在网关层统一限流。
- `ADMIN_USERNAME` / `ADMIN_PASSWORD`（api）：首次启动创建管理员账号时使用。日志只提示账号已就绪和密码来源，不打印明文。内置默认密码只为兼容既有部署保留，生产环境必须显式设置 `ADMIN_PASSWORD`。
- `NODE_ENV`：设为 `production` 时启用上述生产校验与告警。

## 其它约定

- 改表或改列时：改 `apps/api/src/db.ts` 或 `apps/mobile-api/src/db.ts` 的建表 SQL → `node scripts/gen-db-types.mjs` 重新生成 `packages/shared/src/server/db-schema.ts` → 同步 `rows.ts` 解析器与 `scripts/smoke-runtime.mjs` 断言。生成器幂等，连续运行输出一致。
- 两个后端共用 SQLite：先启动 `api`（它负责建表与 seed），再启动 `mobile-api`。
- 共用同一个 `DATA_DIR`（同一个 `app.db`）的两个服务必须**串行启动**：先起 `api` 并等它 HTTP 就绪，再起 `mobile-api`。并发启动时两个进程各自跑建表 SQL 会争同一个文件的写锁，谁先拿到锁谁赢，是竞态（CI 上表现为 `database is locked`）。`scripts/smoke-mobile-web.mjs` 保持「两个服务共用一个 `DATA_DIR`」的现状，只按串行顺序启动。
- 移动端练习口径：`apps/mobile/app/(tabs)/practice.tsx` 一局 10 题（听写固定 5 句 + 听词选义/听句选中文/补声调/中译越随机补足），出题与计分在 `apps/mobile/src/features/practice-session.ts`，判分复用 `@viet/shared/quiz`（补声调 `exact`，其余输入题 `toneless`）。得分 = 答对数 / 总题数；答对按共享 Leitner 晋级（`good`），答错回到盒子 1（`again`）并列入结算页待复习队列；完成一局逐张写入 `/api/v1/progress/cards/:kind/:itemId/grade`。
- 升级旧数据库（仍是 `mobile_users` 等旧表）时先跑 `node scripts/migrate-accounts.mjs`（幂等，可重复执行），迁移后再用 `node scripts/check-db.mjs` 体检；脚本只在副本或目标库上按参数执行，不会自动改写源库。
- `apps/mobile-api` 的 build 用 tsup 打包（`noExternal: ['@viet/shared']`），因为 `@viet/shared` 的 exports 指向 `.ts` 源，Node 无法在运行时直接加载。
- 测试：api 与 mobile-api 用 `node --import tsx --test`，在测试内 spawn 真实服务；纯函数测试放在同目录 `*.test.mjs` / `*.test.ts`。
- test 脚本一律传**显式 glob**（如 `node --test "src/**/*.test.mjs"`、`tsx --test "src/*.test.ts"`），引号包住整串让 Node 自己展开；**不要传目录**（如 `node --test src`）——Node 24 会把它当模块路径报 `Cannot find module '.../src'`，Node 26 却能跑通，本机跑绿会掩盖这个差异。仓库脚本要同时在 Node 24（CI）与 26（本机）成立，改完用 `PATH=<node24>/bin:$PATH bash scripts/verify.sh` 复跑一次；结构规则 `test-scripts-use-glob` 会拦回归。
- 测试与脚本不得依赖 git 历史对象（CI 是浅克隆：`actions/checkout` 默认 `fetch-depth: 1`，历史提交对象不存在，本地有完整历史所以容易「本地绿、CI 红」）：需要历史里的样本文件就固化成 `scripts/fixtures/` 下的夹具再从文件读；结构规则 `no-git-history-in-tests` 会拦 `git show` / `git log` / `git cat-file` 之类的写法。
- 先减法后加法：能删或复用就不再叠兼容层；没有调用方的抽象直接删。
- 不轻易加依赖：先看 Node 内置能力或现有脚本能否覆盖。
- 跨模块改动在根目录 `decisions.tsv` 追加一行（列：`ts`、`phase`、`decision`、`why`、`evidence`、`result`），只追加不改写。
