# pstack 改造方案：越语学堂

方法：`/Users/qin.qin/.orca/bots/ai/skills/pstack/SKILL.md`（poteto-mode、figure-it-out、how、why、architect、principle-*）。
本文按 figure-it-out 的 Phase A（定框）和 Phase B（设计流程）组织。执行中的决定写在仓库根目录 `decisions.tsv`。

## 1. 项目摸底

**是什么，给谁用。** 面向中文母语者的越南语学习应用「越语学堂」，内容走河内音，覆盖发音、词汇、句子、语法、练习、Leitner 复习和进度。目前有面向学员的 Web SPA、Expo 移动端，以及给内容/客户运营用的中后台。

**技术栈与模块边界**（npm workspaces，Node >= 22.5）：

| 路径 | 职责 | 技术 |
| --- | --- | --- |
| `packages/shared` | 静态课程内容（8 单元 / 25 课 / 315 词 / 150 句）、发音数据、类型、全局 CSS | 纯数据 + 类型，无运行时依赖 |
| `packages/mobile-contracts` | 移动端 DTO 类型 + Leitner 调度纯函数 | 纯 TS，有单测 |
| `apps/api` | 主后端：内容、音频、翻译、客户账号（Cookie 会话）、管理员后台、回收站 | Express 5 + `node:sqlite`，tsx 开发 / tsup 打 dist，端口 8787 |
| `apps/web` | 学习端 SPA | React 19 + Vite + react-router，端口 5173 |
| `apps/admin` | 内容中后台 SPA | React 19 + Vite + hash router，端口 5174 |
| `apps/mobile-api` | 移动端 API：JWT + refresh token 轮换、进度 | Express 5 + `node:sqlite`，与 `apps/api` 共用同一个 SQLite 文件，端口 3001 |
| `apps/mobile` | Expo 移动端 | Expo Router / React Native |

数据流：`apps/api` 首次启动时把 `packages/shared` 的静态内容和 `apps/web/public/audio/vi` 的 mp3 导入 SQLite（`DATA_DIR/app.db`，默认 `apps/api/data/`），Web 学习端启动时 `GET /api/content` 覆盖静态内容（失败则退回静态兜底）。`apps/mobile-api` 只读内容表，只写自己的 `mobile_*` 表。

**怎么跑 / 测 / 构建 / 部署。**
- 开发：`npm run dev`（api + web + admin），`mobile-api` 与 `mobile` 需单独启动。
- 测试：`npm test` 只覆盖 `apps/api`（6 个，spawn 真实服务）、`apps/web`（8 个纯函数）、`mobile-contracts`（3 个）。`mobile-api`、`admin`、`web` 页面渲染无测试。
- 构建：`npm run build` 原先只构建 api / web / admin，不含 mobile-api。
- 部署：`railway.json` 指向 `@viet/api`（Railway 试用已到期，正迁 Oracle VPS，见项目记忆）；`.github/workflows/deploy-pages.yml` 只构建并发布 web + admin，不跑任何检查。

**历史提交里的坑。**
- `1cce617` / `058487d` / `a5ac2bd`：代理后注册限流误伤，三次修复（信任代理、解析 `TRUST_PROXY`、多级代理），已有回归测试。
- `7d361cf`：回收站恢复产生孤儿课程导致首页崩溃，已有回归测试。
- `c52ece7` + 相关提交：课程内容为空或单元数超过 8 时首页/地图白屏，已有纯函数测试。
- `apps/api/tsup.config.ts` 注释记录了生产才暴露的 `node:` 前缀被剥离问题。说明「构建成功」不等于「产物能启动」。

**现有文档。** 没有 `AGENTS.md`、`CLAUDE.md`、`README.md`。`DESIGN.md` 是视觉设计系统；`app-implementation-tasks.md` 是未勾选的验收清单；`prd-vietnamese-learning-app.html` 是产品 PRD。三者都不说明怎么运行和验证。`.uploads/` 有一张无引用的遗留截图。

## 2. 现状问题（带证据）

1. **契约类型与真实响应不符，且服务端不引用契约。**
   - `packages/mobile-contracts/src/types.ts` 的 `PronunciationPayload` 写的是 `tones[].exampleVi / exampleZh`，真实响应（`apps/api/src/contentDb.ts:getPronunciation`、shared 的 `ToneItem`）是 `tones[].example.vi / zh`；`minimalPairs` 写的是 `pairs[]`，真实是 `{pair, zh, point}`。
   - `apps/mobile-api/src/modules/content.ts:7-10` 注释说明 NodeNext 解析不了 contracts 的 `.ts` exports，于是在本地重抄了 5 个 DTO 接口，`package.json` 里对 `@viet/mobile-contracts` 的依赖其实没被 import。
   - 已导致线上级 bug：`apps/mobile/app/(tabs)/index.tsx:43-46` 读 `tone.exampleVi`，真实字段不存在，首页发音热身永远显示兜底文案 `Xin chào / 你好`。
   - `SentenceDetailDto.chunks: string[]` 真实是 `{vi, zh, role, vocabId?}[]`（实测 `l1-1` 第一句返回对象数组）。
2. **同一规则多处重复实现。** Leitner 间隔 `[1,2,4,7,15]` 有 4 份（`apps/web/src/lib/progress.ts`、`apps/api/src/accounts.ts`、`apps/mobile-api/src/modules/progress.ts`、`packages/mobile-contracts/src/leitner.ts`）；密码哈希有 2 套格式（`apps/api/src/auth.ts` 的 `salt:hash`，`apps/mobile-api/src/modules/auth.ts` 的 `scrypt$salt$hash`）；账号表有 2 套（`users` 与 `mobile_users`）；`DbClient/jsonParse/now` 在 `apps/api/src/db.ts` 与 `apps/mobile-api/src/db.ts` 各一份；移动端 `messageOf` 4 份。
3. **数据库行全是 `any`。** `apps/api/src/contentDb.ts` `type Row = any`，`apps/mobile-api/src/modules/{content,audio,progress,auth}.ts` 同样。SQL 列名写错只能运行时发现。
4. **安全缺口。** `mobile-api` 注册/登录/刷新没有限流，`app.use(cors())` 全开，`/refresh` 不检查 `mobile_users.disabled`；`apps/api/src/auth.ts:33` 启动时把默认管理员密码打印到日志。
5. **死代码与半成品。** `apps/api/src/tts.ts` `VOICE_LABELS`、`apps/api/src/contentDb.ts` `getPronunciationRow` 与 `PRONUNCIATION_KEYS` 无引用；`apps/mobile/src/api/client.ts` `getRefreshToken`、`apps/mobile/src/features/learning.tsx` `refreshProgress` / `saveScore`、`apps/mobile/src/api/endpoints.ts` `contentApi.unit/vocabulary`、`authApi.me/logout` 无调用方；`apps/mobile/app/(tabs)/practice.tsx:48` 卡片链接指向当前页自身；`apps/web/src/lib/quiz.ts:29-33` 的 `checkAnswer` 两个分支等价，`toneless` 名不副实。
6. **验证缺口。** 根 `build` 不含 `mobile-api`；测试不启动构建产物；CI 只 build 不 typecheck/test；没有任何工具检查类型压制、跨包导入或契约漂移。

## 3. 「防垃圾代码」的缺口

只写在文档或脑子里的约束：

- 改完要跑哪些检查，以及必须跑真实构建产物和真实页面。
- `mobile-api` 与 `api` 共用同一个 SQLite 文件，启动顺序与表归属。
- 各 app 之间不允许互相 import，`packages/*` 只能做纯数据和类型。
- 移动端 DTO 的唯一定义在 `packages/mobile-contracts`。

值得固化成检查的反复错误：

| 反复出现的问题 | 现有保护 | 本次处理 |
| --- | --- | --- |
| 代理 / 限流配置（3 次提交） | 已有集成测试 | 纳入 `verify.sh` |
| 空内容 / 越界导致白屏（多次） | 已有纯函数测试 | 纳入 `verify.sh` |
| 构建成功但 dist 启动失败 | 无 | 运行时 smoke 启动 dist 产物 |
| 类型撒谎、手抄 DTO | 无 | mobile-api 编译期引用 contracts；结构检查禁止重抄 DTO |
| 类型压制、`any` 扩散到 UI | 无 | 结构检查，当前违例为 0 |
| 跨包 / 跨 app 乱导入 | 无 | 结构检查，当前违例为 0 |

## 4. Phase A：定框

**定义完成（可证伪）。**

- D1：在干净工作区执行 `bash scripts/verify.sh`，退出码 0；输出的最后一行是 `VERIFY PASSED`。任一检查被人为破坏时退出码非 0。
- D2：改动前基线写入本文第 6 节，含命令、退出码、测试数、耗时。
- D3：`node --test scripts/*.test.mjs` 覆盖每条结构规则。每条规则至少有一个合成反例证明会报红，且当前仓库扫描结果为 0 违例。
- D4：`apps/mobile-api` 从 `@viet/mobile-contracts/types` 导入 DTO，不再本地声明同名接口。把 contracts 的 `PronunciationPayload.tones` 元素改成 `exampleVi` 时 `npm run typecheck` 退出码非 0；恢复后为 0。运行时 smoke 断言 `/api/v1/content` 的 `pronunciation.tones[0].example.vi` 为非空字符串。
- D5：`AGENTS.md` 不超过 80 行，只含布局、验证入口、可被检查的硬约束；不写和代码不符的说明。
- D6：死代码清理提交前后 `verify.sh` 均通过；被删符号全仓库引用数为 0。
- D7：`decisions.tsv` 每个单元至少一行，`evidence` 填路径、SHA 或命令输出。

判定只用 `VERIFIED` / `NOT VERIFIED` / `INCONCLUSIVE`，`INCONCLUSIVE` 不算通过。

**范围与工作量。** 6 个单元，每个 15 到 40 分钟，共约 2 到 3 小时。不做：部署、Oracle VPS 迁移、拆并两套账号体系、移动端练习/进度产品功能、引入 eslint/prettier/playwright 等新依赖、改动主工作区。

**Rigor 级别：高。** 改动横跨全部 5 个应用和 2 个共享包，影响之后所有 Agent 的验证方式，且主人是离线审阅。每单元独立提交，先跑检查再进下一个。

## 5. Phase B：单元与检查（按风险排序）

脚手架（验证与约束）：

| 单元 | 内容 | 可执行检查 | 风险 |
| --- | --- | --- | --- |
| U0 脚手架 | `scripts/verify.sh`、`scripts/smoke-runtime.mjs`、`scripts/smoke-web.mjs`，根 `build` 纳入 `mobile-api` | `bash scripts/verify.sh` 退出码 0；人为制造 typecheck 错误、断言失败、页面文案缺失时均非 0 | 低 |
| U1 契约护栏 | contracts 类型对齐真实响应；`mobile-api` 编译期引用 contracts；修复移动端首页发音热身字段；smoke 增加字段断言 | 先加断言跑到红；改 contracts 字段类型后 `npm run typecheck` 红 | 中（含 2 行行为修复） |
| U2 结构检查 | `scripts/check-structure.mjs` + `scripts/check-structure.test.mjs`，接入 `verify.sh` | `node --test scripts/*.test.mjs` 全绿；每条规则反例报红；当前仓库 0 违例 | 低 |
| U3 CI | `.github/workflows/ci.yml` 跑 `npm ci && bash scripts/verify.sh` | 本地只能做 YAML 语法与命令检查；远端运行需推送，本次不做 | 低 |

清理（行为保持不变）：

| 单元 | 内容 | 可执行检查 |
| --- | --- | --- |
| U4 死代码 | 删除第 2 节第 5 条列出的无引用导出；简化 `checkAnswer` 等价分支 | 删除前后 `verify.sh` 全绿；被删符号 grep 计数 0 |
| U5 文档 | 新增简短 `AGENTS.md` | 行数 <= 80；文中命令逐条可运行；结构检查规则与文中约束一致 |

产品改进（需要主人定方向，本次不做，见第 7 节）：移动端练习与成绩、两套账号、限流与 CORS、实时内容与静态题库一致性、Leitner/密码哈希单源化、API 层 `Row` 类型化。

## 6. 基线（引入脚手架前，2026-12-20）

在干净 worktree（`biubiubiubbb/pstack-refactor`，HEAD `7cc859b`）执行 `npm ci`（退出码 0）后：

| 命令 | 退出码 | 结果 | 耗时 |
| --- | --- | --- | --- |
| `npm run typecheck` | 0 | 6 个 workspace 全部通过 | 7.1s |
| `npm test` | 0 | api 6 通过，web 8 通过，mobile-contracts 3 通过，共 17 | 3.4s |
| `npm run build` | 0 | api 391.71 KB，web 577.18 KB JS，admin 382.02 KB JS | 6.2s |
| `npm run build -w @viet/mobile-api` | 0 | tsc 输出 dist | < 2s |

注意：基线全绿，同时第 2 节第 1 条的类型撒谎（`tone.exampleVi`）在基线下不会被任何检查发现。这就是 U1 要先让 smoke 断言变红再修复的原因。

引入 `scripts/verify.sh` 后对同一状态的基线：

| 步骤 | 结果 |
| --- | --- |
| typecheck | 通过 |
| test | 17 通过 |
| build（含 mobile-api） | 通过 |
| runtime smoke（dist 启动 api + mobile-api，真实 HTTP） | 12 项全部 ok |
| web smoke（构建产物 + 无头 Chrome 渲染首页与 admin 登录页） | 2 项全部 ok |
| 总计 | `VERIFY PASSED`，退出码 0，墙钟 26.3s |

harness 报红能力验证（均为临时改动，已还原）：

- 在 `apps/web/src/__red_probe.ts` 写入类型错误，`npm run typecheck` 退出码 2。
- 把 smoke 断言 `defaultVoice === 'female'` 改成 `'male'`，`node scripts/smoke-runtime.mjs` 退出码 1，断言输出 `actual: 'female', expected: 'male'`。
- 把 web smoke 期望文案 `今日复习` 改成不存在的字符串，`node scripts/smoke-web.mjs` 退出码 1，输出 `web 首页未渲染今日复习区`。

## 7. 需要主人定方向的产品决策

1. **两套账号体系。** Web 用 `users` + Cookie，移动端用 `mobile_users` + JWT，进度表各一套。要不要合并账号、共享学习进度。
2. **`mobile-api` 安全基线。** 注册/登录限流额度、CORS 白名单、刷新时是否校验禁用状态、`JWT_SECRET` 生产配置方式、是否停止打印默认管理员密码。
3. **移动端练习与成绩。** `apps/mobile/app/(tabs)/practice.tsx` 目前是入口占位，卡片链接指向自身，`saveScore` 无 UI 调用。练习形态和计分口径由产品定。
4. **Web 练习题库来源。** `apps/web/src/pages/PracticePage.tsx` 直接读静态 `VOCAB` / `SENTENCES`，后台编辑不会反映到练习页；是否切到实时内容。
5. **规则单源化。** Leitner 间隔、密码哈希、DB 封装是否收敛到一个共享包。这是跨包重构，行为上应保持不变，建议单独一轮。
6. **API 数据边界。** `apps/api` 与 `apps/mobile-api` 的 `Row = any` 是否改为按表声明行类型并在边界解析。

## 8. 执行记录

决策与证据逐行追加在 `decisions.tsv`。落地提交（按顺序）：

| 单元 | 提交 | 内容 | 验证 |
| --- | --- | --- | --- |
| U0 | `4c8927a` | `scripts/verify.sh` + 两个 smoke 脚本 + 根 build 纳入 mobile-api + 本文档与决策日志 | 改动前 `VERIFY PASSED`，26.3s；人为破坏三项检查均退出非 0 |
| U1 | `10e96db` | contracts 类型对齐真实响应；mobile-api 编译期引用 contracts；修复移动端首页 `tone.example.vi` | 修复前 `typecheck` 因 `exampleVi` 报 TS2551；两个反例（contracts 改字段、mapVocab 漏字段）均报红；改动后 `VERIFY PASSED` |
| U2 | `c3e77e2` | `scripts/check-structure.mjs` 7 条规则 + `check-structure.test.mjs` 9 项反例测试 | 当前仓库 115 文件 0 违例；7cc859b 旧 content.ts 被抓出；`VERIFY PASSED` |
| U3 | `64652b8` | `.github/workflows/ci.yml` | YAML 本地解析通过；远端未运行（未推送，INCONCLUSIVE） |
| U4 | `5b1cd6c` | 删除 11 个 0 引用符号；简化 `checkAnswer` 等价分支 | 删除前后 `VERIFY PASSED`；被删符号 grep 计数 0 |
| U5 | 本次提交 | 新增 `AGENTS.md`（45 行）与 `CLAUDE.md`（引用 AGENTS.md） | 行数 <= 80；文中命令均可运行 |

未完成（需要主人定方向或另行排期）：第 7 节的产品决策；CI 远端实际运行；移动端页面级自动化验证（目前只覆盖 typecheck、契约与 mobile-api 运行时）。

## 9. 风险与数据库体检（U8）

**风险：旧数据库兼容性。** U7 把读取改成严格解析后，旧库中任何字段类型不符、枚举越界或损坏的 JSON 都会让接口返回 500。因此部署前必须对目标数据库跑一次体检。

**脚本。** `node scripts/check-db.mjs [数据库路径]`，路径也可用 `--path` 或环境变量 `VIET_DB_PATH`，默认指向仓库内 `apps/api/data/app.db`。
- 默认先把数据库连同 `-wal` / `-shm` 复制到临时目录，再以 `readOnly: true` 打开副本检查；源库只被字节读取，不会被打开写入，也不做迁移。
- `--in-place` 直接以 `readOnly: true` 打开原库（SQLite 只读连接不会写入）。
- 逐表调用 `apps/api/src/rows.ts` 与 `apps/mobile-api/src/rows.ts` 的行解析器（字段类型、枚举、JSON 字段），输出每张表行数、非法行清单（表名、主键、字段、实际值、期望）与结论 `DB CHECK PASSED` / `DB CHECK FAILED`。
- 退出码：0 全部合法；1 存在非法行；2 数据库不存在或无法打开。

**真实数据库体检结果（2026-12-20）。** 对象：`/Users/qin.qin/orca/vietnamese-learning/apps/api/data/app.db`（临时副本模式；运行前后源库与 `-wal` / `-shm` 的修改时间未变化）。

| 项 | 结果 |
| --- | --- |
| 表数量 | 20（全部有解析器，无未覆盖表） |
| 总行数 | 2496 |
| 非法行 | 0 |
| 结论 | `DB CHECK PASSED`，退出码 0 |

行数分布：`units` 8、`lessons` 25、`vocab` 315、`sentences` 150、`pronunciation` 6、`config` 1、`audio_assets` 1990、`admin_users` 1；`admin_sessions`、`translate_cache`、`users` 系列 4 张表与 `mobile_*` 5 张表均为 0 行。

`--in-place` 模式在同一数据库的只读副本（`chmod 444`）上验证通过，输出一致。

## 10. 部署前置检查（U9）

**脚本。** `node scripts/preflight.mjs` 默认按生产标准检查，逐项输出 `[PASS]` / `[FAIL]` / `[WARN]`，最后一行 `PREFLIGHT PASSED` 或 `PREFLIGHT FAILED`，有 FAIL 时退出码 1。`--mode=dev` 时生产项缺失只降级为 WARN（开发与 verify 用），显式配置的非法值仍然 FAIL。

检查项：
- `NODE_ENV`：是否 production。
- `JWT_SECRET`：必须存在且不能是开发默认值 `mobile-dev-secret`。
- `ADMIN_PASSWORD`：未设置时 FAIL 并明确提示会使用内置弱默认密码 `admin123`。
- `CORS_ORIGINS`：已设置时列出解析后的来源；未设置时 FAIL 并列出默认只放行的本机来源（localhost / 127.0.0.1 的 5173、5174、8081）。
- `MOBILE_REGISTER_LIMIT_PER_HOUR`、`MOBILE_LOGIN_LIMIT_PER_HOUR`、`MOBILE_REFRESH_LIMIT_PER_HOUR`：已设置时必须是正整数，否则 FAIL；未设置时提示默认值 10 / 30 / 60。
- 数据库文件：`PREFLIGHT_DB_PATH`，否则 `DATA_DIR/app.db`，否则 `apps/api/data/app.db`；检查存在且可读。
- 构建产物：`apps/api/dist/index.js`、`apps/web/dist/index.html`、`apps/admin/dist/index.html`、`apps/mobile-api/dist/index.js`。

`scripts/preflight.test.mjs` 覆盖：全部就绪 PASS、缺 JWT_SECRET FAIL、JWT_SECRET 为开发默认值 FAIL、限流额度为负数/零/小数/非数字 FAIL、缺 ADMIN_PASSWORD 提示弱默认 FAIL、缺 CORS_ORIGINS FAIL、缺数据库或构建产物 FAIL、开发模式缺失项只 WARN 且 PASS。`scripts/verify.sh` 在 build 之后以 `--mode=dev` 跑一次轻量检查；`AGENTS.md` 的验证入口与新增的「部署前检查」小节已写入两个脚本的用法。

## 11. 重复实现收敛

### U10 Leitner 间隔收敛

- 唯一实现：`packages/shared/src/leitner.ts`（`@viet/shared/leitner`），纯函数无副作用：`LEITNER_INTERVAL_DAYS = [1, 2, 4, 7, 15]`、`nextLeitnerBox(previousBox, grade)`（good 晋级、封顶 5；again 降回 1）、`leitnerIntervalDays(box)`、`leitnerDueAt(nowMs, box)`。
- 迁移调用方：`apps/api/src/accounts.ts`、`apps/mobile-api/src/modules/progress.ts`、`apps/web/src/lib/progress.ts`、`packages/mobile-contracts/src/leitner.ts`（保留 `gradeReviewCard` / `orderReviewItems` 契约适配，内部委托 shared）；删除 4 份本地 `BOX_DAYS` / `LEITNER_INTERVAL_DAYS` 与内联计算。
- `apps/mobile-api` 构建从 `tsc` 改为 `tsup`（`noExternal: ['@viet/shared']`、`removeNodeProtocol: false`），使 dist 自包含 shared 纯函数，运行时不再直接加载 `.ts` 源。
- 结构检查新增 `leitner-single-source`：`packages/shared/` 之外出现 `BOX_DAYS` / `INTERVAL_DAYS` 常量表、`[0,1,2,4,7,15]` / `[1,2,4,7,15]` 字面量或 `nextCard` / `nextLeitnerBox` / `leitnerIntervalDays` / `leitnerDueAt` 定义即报红；`packages-stay-pure` 定向放行 `packages/mobile-contracts` → `@viet/shared/leitner`；`app-import-boundaries` 放行 `mobile-api` → `@viet/shared`。
- 测试：`packages/shared/src/leitner.test.ts` 覆盖盒子晋级（1→2→3→4→5→5）、封顶、间隔 1/2/4/7/15 天与 again 降级回 1；`packages/mobile-contracts/src/leitner.test.ts` 保留契约层断言。

### U11 密码哈希收敛

- 唯一实现：`packages/shared/src/server/password.ts`（`@viet/shared/server/password`），仅后端引用，不经过 shared 主入口，不会进入 web/admin/mobile bundle。
- 格式标识与新格式：`PASSWORD_HASH_FORMAT = 'scrypt$v1'`，写入 `scrypt$v1$<salt>$<hash>`（16 字节随机 hex 盐，scrypt keylen 64）。
- 历史兼容：`parsePasswordHash` 在边界一次性识别 `scrypt-v1`、`legacy-scrypt`（`scrypt$salt$hash`，mobile-api 旧格式）与 `legacy-colon`（`salt:hash`，api 旧格式），返回带格式标签的 `ParsedPasswordHash`；无法识别返回 `null`，`verifyPassword` 按校验失败处理。内部 `matchesParsed` 只接收已解析类型，不再二次解析格式。
- 调用方迁移：`apps/api/src/auth.ts`、`apps/api/src/accounts.ts`、`apps/mobile-api/src/modules/auth.ts` 改为从 `@viet/shared/server/password` 导入；两处本地 `hashPassword` / `verifyPassword` 实现删除，不留兼容转出口。
- 结构检查新增 `password-hash-single-source`：`packages/shared/` 之外出现 `hashPassword` / `verifyPassword` 定义、`scryptSync` 或 `scrypt$` 字面量即报红；`packages-stay-pure` 允许 `packages/shared/src/server/` 引用 `node:` 内置模块，前端共享模块仍禁止。
- 测试：`packages/shared/src/server/password.test.ts` 5 项覆盖新格式写入与校验、两种旧格式校验、错误密码拒绝、畸形哈希边界失败、两处旧实现已删除且改为导入共享模块；`grep -rn "function hashPassword\|function verifyPassword\|scryptSync" apps packages --include="*.ts" --include="*.tsx"`（排除 shared/node_modules/dist）退出码 1（0 命中）。

### U12 DbClient / jsonParse / now 收敛

- 唯一实现：`packages/shared/src/server/db.ts`（`@viet/shared/server/db`）：`DbResult`、`DbStatement`、`DbClient` 类型、`createDbClient(path)`（内部 `new DatabaseSync(path)` 并以 `unknown` 断言为 `DbClient`，查询结果保持 `unknown`）与 `now()`。
- `jsonParse`：经核查 U7 引入 `rows.ts` 解析器时已从 api 与 mobile-api 两处删除，当前全仓 0 处定义/引用；结构规则仍拦截其重新出现。
- `apps/api/src/db.ts` 与 `apps/mobile-api/src/db.ts` 删除本地 `DbResult`/`DbStatement`/`DbClient` 类型、`new DatabaseSync` 与本地 `now`，只保留各自的路径解析、建表 SQL 和 `db = createDbClient(...)`。
- 调用方改引用：api 的 `seed.ts`、`audio.ts`、`accounts.ts`、`translate.ts`、`index.ts`、`auth.ts` 与 mobile-api 的 `modules/auth.ts`、`modules/progress.ts` 改为从 `@viet/shared/server/db` 导入 `now`；`rows.ts` 边界解析与抛错语义未改动。
- 结构检查新增 `shared-utils-single-source`：`packages/shared/` 之外出现 `now` / `jsonParse` / `createDbClient` 函数定义、`DbClient` / `DbStatement` 类型声明或 `new DatabaseSync` 即报红。
- 测试：`packages/shared/src/server/db.test.ts` 验证 `createDbClient(':memory:')` 的 `exec` / `prepare` / `run` / `get` / `all` 与 `now()` 返回值；先写反例测试证明规则报红，再实现转绿。

## 12. 功能地图与本地验证技能（U13 / U14）

### 功能地图（U13）

- 目录 `docs/feature-map/`：11 个功能页（单元与课程浏览、词汇学习、句子练习、发音与字母、音频、复习与 Leitner 进度、web 练习、admin 后台编辑、账号登录与注册、移动端学习流程、移动端 API）+ `README.md` 总入口。
- 每页统一结构：`这个功能是什么` / `子功能` / `用户路径` / `验证入口` / `坑`；`验证入口` 第一行标记 `自动验证：有` 或 `自动验证：无`。
- README 含功能清单表（功能、页面文件、验证入口、是否有自动验证）、统计与待验证清单。当前统计：有自动验证 6、无自动验证 5（覆盖率 6/11 = 55%）。

### 本地验证技能与工具（U14）

- `.claude/skills/verify-viet/SKILL.md`：项目本地 skill，写清何时使用、30 秒速查、四个服务的端口与启动命令、单条检查、完整 verify、数据库体检、部署前置与常见故障对照表。
- `scripts/control-viet.mjs`：统一 CLI——
  - `doctor [--root <dir>]`：Node 版本（>= 22.5）、依赖与 `@viet/*` workspace 链接、端口 8787/5173/5174/3001 占用（占用为 WARN）、四个构建产物缺失（FAIL）或源码更新于产物（WARN），每项给出下一步；有 FAIL 退出码 1。
  - `up [--services api,web]` / `down` / `status`：后台启动与停止 `npm run dev:api` / `npm run dev:web`，pid 存 `.viet/run/*.pid`，日志存 `.viet/logs/*.log`，等待端口就绪后返回；只管理自己启动的 pid。
  - `smoke <runtime|web>`：代理 `scripts/smoke-runtime.mjs` / `scripts/smoke-web.mjs`。
  - `db [--path ...] [--in-place]`：代理 `scripts/check-db.mjs`。
  - `verify`：代理 `bash scripts/verify.sh`；未知参数/缺参数打印用法并退出码 2。
- `scripts/control-viet.test.mjs`（6 项）：doctor 成功路径、缺依赖与缺产物 FAIL 及下一步提示、过期/端口占用 WARN 不误判 FAIL、CLI 失败退出码 1、未知子命令/缺子命令/未知 smoke 组退出码 2 与用法提示、parseArgs 解析。
- 实跑记录：`node scripts/control-viet.mjs doctor` 真实输出 10 项检查（Node/依赖/4 端口/4 产物），结果为 PASS（当时本机 8787 与 3001 已被其他进程占用，按设计只报 WARN）；`node scripts/control-viet.mjs smoke runtime` 通过。

## 13. 功能地图与验证的机器检查（U15）

- 结构检查新增 `feature-map-verification-entries`（`scripts/check-structure.mjs`）：
  - `docs/feature-map/README.md` 必须存在；
  - 除 README 外每个 md 必须包含 `## 验证入口` 小节（标题含「验证入口」）；
  - 「验证入口」小节里反引号中的仓库路径（`scripts/`、`apps/`、`packages/`、`docs/`、`.claude/` 前缀，忽略 `/dist/` 构建产物与通配符）必须真实存在，不存在直接报红并列出路径。
- 先写反例测试证明规则报红：`node --test scripts/check-structure.test.mjs` → tests 17 / pass 15 / fail 2（缺验证入口小节、引用不存在的 `scripts/not-exist.mjs`、缺 README 都被抓到）；实现后 17/17 通过。
- 新增 `scripts/feature-map-coverage.mjs`：按功能页「验证入口」第一行的 `自动验证：有/无` 标记与小节内是否存在反引号命令统计覆盖率，输出总数、有/待验证清单与百分比；`scripts/feature-map-coverage.test.mjs` 覆盖有/无混合统计与缺目录返回 null。
- `scripts/verify.sh` 在结构检查之后增加 `feature map coverage` 步骤；`AGENTS.md` 验证步骤与硬约束同步更新。
- 当前统计：功能页 11，有自动验证 6、待验证 5，覆盖率 55%。待验证清单（给主人）：web-practice（`apps/web/src/lib/quiz.ts` 判分单测与 `/practice` 五种题型页面断言）、vocabulary（词汇页 UI）、sentence-practice（句子练习/影子跟读 UI）、pronunciation（发音页 UI）、mobile-learning（Expo 界面级自动化测试）。
- 验证证据：`bash scripts/verify.sh` 退出码 0（VERIFY PASSED）；单测 14+11+8+3+8+37=81 全通过；结构检查 11 条规则 125 文件 0 违例；`node scripts/control-viet.mjs db --path <真实库>` 输出 20 表 2496 行 0 非法 `DB CHECK PASSED`；`node scripts/control-viet.mjs smoke web` 通过。

## 14. 补齐功能地图自动验证

### U16 Web 练习判分与题型验证

- 新增 `apps/web/src/lib/quiz.test.mjs`（纳入 `npm test -w @viet/web`），4 项测试覆盖：`stripTones`（六个声调、ă/â/ơ/ư 附加符号、đ/Đ、大小写与空白、多音节、不去标点）、`normalizeAnswer`（大小写、首尾空白、首尾标点、连续空白、NFC、保留内部标点与声调）、`checkFill`（精确比对 + accept 备选 + 部分正确/多词/空串边界）、`checkAnswer`（`exact` 与 `toneless` 两种模式判定一致，无声调输入判错）。未改 `apps/web/src/lib/quiz.ts` 判分逻辑。
- 新增 `scripts/lib-browser.mjs`：无头 Chrome 启动 + CDP 连接（Node 内置 `WebSocket`）与 `Page` 封装（导航、表达式求值、轮询等待、原生 setter 输入、按文本点击、Cookie 注入），并承接原 `smoke-web.mjs` 的 `findChrome` / `createSiteServer`（`smoke-web.mjs` 改为导入复用，行为不变）。
- 新增 `scripts/smoke-pages.mjs`（先支持 `practice` 组，后续 U17/U18 扩展）：起 api 构建产物 + 静态站 + 无头 Chrome，注册账号注入 `user_session` Cookie，逐个跑 `/practice?mode=...` 五种题型：选择/输入答案并提交，断言对错反馈文案、答错展示正确答案、结束页「本组得分 X / N」与答对次数一致、「去复习」入口；「补全声调」输入去调文本断言判对或提示声调不对，「听写句子」乱填断言判错并展示正确答案，「中译越」按当前中文释义从 `/api/content` 反查越南语，唯一对应时断言判对。
- `scripts/verify.sh` 在 web smoke 后新增 `page smoke` 步骤；`AGENTS.md` 验证步骤增至 10 步；`docs/feature-map/web-practice.md` 更新为 `自动验证：有` 并修正坑（真实现状：`checkAnswer` 严格比对含声调，`toneless` 模式只影响提示）；README 统计更新为 7/11（64%）。
- 实测：`npm test -w @viet/web` 12 项通过；`node scripts/smoke-pages.mjs practice` 五种题型全部通过；`bash scripts/verify.sh` 退出码 0（VERIFY PASSED），覆盖率 `7/11（64%）`。

### U17 词汇页与句子练习页断言

- `scripts/smoke-pages.mjs` 新增 `vocabulary` 与 `lesson-practice` 两组：
  - `/vocabulary`：断言 315 张 `.word-card` 与「共 N 个词条」及 `/api/content` 一致；首卡展示越南语/中文/词性标签与发音按钮；搜索 `xin chào` 与 `你好` 后数量缩小且卡片数量与每张卡片内容匹配，清空恢复全量；存在指向 `/review` 且文案含「复习」的链接。
  - `/lesson/:lessonId/practice`：断言标题「练习 · 课次标题」与「本课共 N 题」；逐题作答（填空乱填、词序逐个点选词块、选择点选项）后每卡出现对错反馈，填空判错展示正确答案/参考答案，乱填至少一次判错；答完出现「得分 X / N」与「完成本课，盖章打卡」，点击后出现「已完成 ✓」且 `/api/account/progress` 的 `completedLessons` 包含该课次。
  - 影子跟读（组件位于 `/pronunciation`）：点「● 开始录音」后断言出现麦克风权限/设备降级提示（无头 Chrome 未授权麦克风）。
- 发现并记录（未改产品行为与判分逻辑）：`apps/web/src/lib/quiz.ts` 的 `checkAnswer(input, answer, _mode)` 忽略 `mode`，统一走 `checkFill` 严格比对（保留声调）；`/practice` 的「补全声调」输入去调文本会判错并提示「字母对了，声调还没写对」。`web-practice.md` 已修正原先「判分允许不带声调」的不准确表述。
- 功能页 `vocabulary.md`、`sentence-practice.md` 更新为 `自动验证：有`；README 统计更新为 9/11（82%）。
- 实测：`node scripts/smoke-pages.mjs vocabulary lesson-practice` 8 项断言全过；`bash scripts/verify.sh` 退出码 0（VERIFY PASSED），覆盖率 `9/11（82%）`。

### U18 发音与字母页断言

- `scripts/smoke-pages.mjs` 新增 `pronunciation` 组：
  - `/pronunciation`：「六个声调」区块恰好 6 行并逐项断言 `name` / `example.vi` / `example.zh` 与「记忆钩子」；「29 个字母」区块 29 张 `.word-card`；「易混音」含「最小对立体」且数量等于接口 `minimalPairs.length`（8）；「标调规则」含两个关键标题。
  - 首页回归断言：「1 分钟发音热身」卡片展示六个声调的 `tone.example.vi`（ba / bá / bà / bả / bã / bạ），且不含 `undefined` / `NaN` / 占位兜底文案（覆盖早期 tone example 字段名写错的回归）。
- `docs/feature-map/pronunciation.md` 更新为 `自动验证：有`；README 统计更新为 10/11（91%），待验证清单只剩 `mobile-learning`。
- 实测：`node scripts/smoke-pages.mjs pronunciation` 2 项通过；`bash scripts/verify.sh` 退出码 0（VERIFY PASSED），覆盖率 `10/11（91%）`。

### U19 修复偶发失败的 mobile-api 测试

- `apps/mobile-api/test/security.test.mjs`：`freePort()` 从 `13000 + Math.random()*1500` 改为向系统申请临时空闲端口（`net.createServer().listen(0, '127.0.0.1')` 取 `address().port` 后 `close`），`startServer` 改为 async；`server.stop()` 改为 async，发送 SIGTERM 后等待子进程 `exit`（5 秒兜底 SIGKILL）再清理临时目录，确保端口与数据目录释放；所有调用点补 `await`。
- 连续运行 5 次 `npm test -w @viet/mobile-api`：每次 11 tests / 11 pass / 0 fail。
- 观察：`apps/mobile-api/test/rows.test.mjs` 仍有同类 `13600 + Math.random()*300` 随机端口写法，未在本轮改动；如后续出现偶发失败可按同样方式替换。

### U20 移动端页面级验证

- 新增 `scripts/smoke-mobile-web.mjs`：用 Expo 官方 web 导出（`npx expo export --clear --platform web --output-dir <临时目录>`，注入 `EXPO_PUBLIC_API_URL` 指向临时 mobile-api；必须 `--clear` 才会重新内联环境变量）→ 静态托管导出产物 → 无头 Chrome + CDP 驱动真实页面；同时起临时 api + mobile-api（共用临时 `DATA_DIR`，mobile-api 的 `CORS_ORIGINS` 放行静态站来源）。
- 覆盖流程（6 项断言）：
  - 未登录访问首页重定向登录页（`欢迎回来` / `越语学堂` / `出发学习`）；
  - 注册新账号（填用户名/密码/昵称）→ 首页 `你好，网页同学`、`今日待复习`、`继续学习`、当前单元与课次；发音热身显示 `发音热身 · ngang 平声` 与 `tone.example.vi` / `tone.example.zh`，且不含兜底文案 `Xin chào`（移动端回归）；
  - 学习 tab：学习地图 `第 1 站`、单元/课次标题、`进行中`；
  - 课次页：`本课目标`、`听对话`/`语法贴士`、`本课新词`；
  - 复习 tab：`剩 20 张` → 点卡片翻面（`释义`、`记得住吗？`）→ 点「记住了」→ `剩 19 张`；
  - 我的 tab：`@smoke_mobile_web`、`按单元进度`、统计项。
- 已知未覆盖细项写入 `docs/feature-map/README.md` 待验证清单：移动端练习 tab、退出登录（RN Web `Alert.alert`）、音频播放、真实录音。
- `scripts/verify.sh` 末尾新增 `mobile web smoke` 步骤；`AGENTS.md` 验证步骤增至 11 步；`verify-viet` 技能速查补充页面级 smoke；`docs/feature-map/mobile-learning.md` 更新为 `自动验证：有`；覆盖率重新计算为 **11/11（100%）**。
- 实测：`node scripts/smoke-mobile-web.mjs` 6 项全过；`node scripts/feature-map-coverage.mjs` 输出 `功能地图自动验证覆盖率：11/11（100%）`；`bash scripts/verify.sh` 退出码 0（VERIFY PASSED）。

### U21 修掉最后一批随机端口（rows.test.mjs）

- `apps/mobile-api/test/rows.test.mjs`：`freePort()` 改为 `net.createServer().listen(0, '127.0.0.1')` 取系统分配空闲端口后 `close`；`finally` 中等待子进程 `exit`（SIGTERM，5 秒兜底 SIGKILL）后再清理临时目录，确保端口与数据目录释放。与 U19 对 `security.test.mjs` 的修法一致。
- 连续 5 次 `npm test -w @viet/mobile-api`：每次 11 tests / 11 pass / 0 fail。

### U22 数据库列名的编译期保护

- 新增 `scripts/lib-db-schema.mjs` + `scripts/gen-db-types.mjs`：从 `apps/api/src/db.ts` 与 `apps/mobile-api/src/db.ts` 的 `db.exec(\`...\`)` 建表 SQL 抽出 SQL，在一个临时 SQLite 库里执行，再用 `sqlite_master` + `pragma table_info` 读出全部 20 张表（含 `mobile_*`）120 列，生成 `packages/shared/src/server/db-schema.ts`（每表一个 `snake_case` 精确行类型 + `DbTableRows` 映射）。生成器幂等：连续两次输出完全一致（临时库用完即删）。
- `packages/shared/package.json` 新增导出子路径 `./server/db-schema`。
- `apps/api/src/rows.ts` 与 `apps/mobile-api/src/rows.ts`：表行类型改为从生成文件派生（别名 / `Pick` / `Omit`），例如 `UnitRow = UnitsRow`、`AdminUserRow = Pick<AdminUsersRow, 'username' | 'password_hash'>`、`MobileUserRow = MobileUsersRow`；聚合查询的行类型（`LessonMetaRow`、`AudioGroupRow` 等）保持手写。解析逻辑与运行时行为未变。
- 编译期保护验证：把生成文件里的 `deleted_at` 故意改成 `deleted_at_typo` 后 `npm run typecheck` 立即报红（`src/rows.ts` 报 TS2353「Object literal may only specify known properties」、`src/contentDb.ts` 报 TS2339），恢复后 typecheck 全绿——列名拼错/漏列从「运行时 500」提前到「typecheck 失败」。
- 新增一致性检查 `scripts/check-db-schema.mjs`：重新生成并与仓库文件逐行比对，不一致时报红并打印重新生成命令 `node scripts/gen-db-types.mjs` 与首个差异行；`scripts/check-db-schema.test.mjs`（4 项）先写反例测试证明能报红（模块不存在 → 红；实现后覆盖「一致通过 / schema 加列未重新生成报红 / 类型文件缺失报红 / 幂等」）。
- `scripts/verify.sh` 在结构检查后新增 `db schema types check` 步骤；`AGENTS.md` 写清生成命令、派生规则与改表流程。
- 实测：`bash scripts/verify.sh` 退出码 0（VERIFY PASSED），单测 14+11+12+3+8+41=89 通过，结构检查 11 条规则 127 文件 0 违例。


### U23 补齐移动端验证缺口（练习 tab / 退出登录 / 音频）

- `scripts/smoke-mobile-web.mjs` 新增 3 项断言：
  - **练习 tab**：`掌握得怎么样？换个方式检验一下。`、5 类题型与各自 `N 题`（对照 `/api/content` 的 `vocab` / `sentences` 数量算出 `Math.min(8, vocab)` / `Math.min(8, sentences)` / `Math.min(5, sentences)`）、`答题小抄`、`高频词抢先练` 与前 5 个词条的越南语/中文。
  - **音频**：断言播放按钮（`[aria-label="播放越南语发音"]`）≥5 个；点击首个按钮后进入播放态（`getComputedStyle().backgroundColor === 'rgb(201, 79, 31)'`，即 `colors.orangeDeep`）——RN Web 0.21 不把 `accessibilityState.selected` 映射成 `aria-selected`，所以用背景色判断。再用独立账号登录拿 access token，请求 `/api/v1/audio/index` 取首个音频路径并取音频字节（200，>1000 字节）。不断言真实发声（无头 Chrome 无声卡）。
  - **退出登录**：RN Web 的 `Alert.alert` 是空实现（`class Alert { static alert() {} }`），红测试先证实不装垫片时点「退出」无弹窗、等待 `欢迎回来` 超时。垫片做法：从导出产物里定位 Alert 模块 ID（`globalThis.__r(458)`），确认 `String(Alert.alert)` 是空壳后替换为 DOM 弹窗（渲染标题/正文/按钮，点击按钮调 `button.onPress`），再断言：弹窗标题 `退出登录`、文案 `退出后本地会话将被清除。` → 点「退出」→ 回到登录页（`欢迎回来`）→ `localStorage` 的 `viet.mobile.session` 为 null → 旧 refreshToken 调 `/api/v1/auth/refresh` 返回 401 `token_reused`。
- 红绿证据：临时去掉垫片运行 `node scripts/smoke-mobile-web.mjs`，练习 tab 与音频断言通过、退出登录报 `等待超时（退出登录确认弹窗）`（EXIT=1）；恢复垫片后 9 项全过（EXIT=0）。
- 文档：`docs/feature-map/mobile-learning.md` 补充三项断言与 RN Web Alert/音频 DOM 的坑；`docs/feature-map/README.md` 待验证清单更新为「真实发声与真实麦克风录音」「RN Web Alert 空实现」。

## 15. 第八轮：主人拍板的产品改动

### U24 宽松判分（判分逻辑收敛到共享包）

- 主人拍板：`/practice?mode=untoned` 接受不带声调的答案。
- 判分逻辑从 `apps/web/src/lib/quiz.ts` 移到 `packages/shared/src/quiz.ts`（`@viet/shared/quiz`），web 与 mobile 共用同一份纯函数，不依赖任何框架：
  - `normalizeAnswer`（大小写 / 首尾空白 / 首尾标点 / 连续空白归一，保留声调）、`stripTones`（去声调与 đ 的横杠）、`checkFill`（严格比对 + accept 备选）、`checkAnswer`（按 `exact` / `toneless` 分派）、`evaluateAnswer`（额外标出「字母对、声调不对」）。
  - `exact` 保留声调严格比对；`toneless` 按去调后的文本比对，`xin chao` 对 `xin chào` 判对；两种模式都支持 accept 备选。
- 调用方迁移：`apps/web/src/pages/PracticePage.tsx`、`apps/web/src/components/SentencePractice.tsx`、`apps/web/src/pages/LessonPracticePage.tsx` 改为 `import ... from '@viet/shared/quiz'`；`apps/web/src/lib/quiz.ts` 与其测试文件删除。
- `apps/mobile` 依赖白名单放开 `@viet/shared`（`app-import-boundaries` 规则同步），移动端练习页的「答题小抄」文案抽到 `apps/mobile/src/features/practice-copy.ts`，由 `apps/mobile/src/features/practice-copy.test.mjs` 锁定「文案说不带声调也能判对」与实现一致。
- 结构检查新增规则 `quiz-single-source`（判分函数只允许在 `packages/shared/src/quiz.ts` 定义），先写反例测试证明报红。
- 行为变化（仅此一处，为主人拍板）：`/practice?mode=untoned` 输入去掉声调的文本现在判对，原「✗ 字母对了，声调还没写对」提示随之删除（该提示在新口径下不可达）。其余题型（听写、中译越）仍是 `exact` 严格比对。

### U27 修复 RN Web 的 Alert 空实现

- 新增 `apps/mobile/src/components/ConfirmDialog.tsx`：自绘确认/提示弹窗（RN `Modal` + `Pressable` + `useConfirmDialog()`），卡片 `testID="confirm-dialog"`、`accessibilityRole="alert"`，按钮 `accessibilityRole="button"`，支持 `ghost` / `primary` / `destructive` 三种色调；`onPress` 先关闭弹窗再执行回调，可链式弹出下一个提示（确认重置 → 已重置）。
- 迁移全部 `Alert.alert` 调用点（4 处，3 个文件）：`apps/mobile/app/(tabs)/profile.tsx` 的退出登录确认、重置进度确认/已重置/重置失败，`apps/mobile/app/(tabs)/review.tsx` 的「评分没同步」，`apps/mobile/app/lesson/[lessonId].tsx` 的「没能记下这一课」；`Alert` 不再从 react-native 导入。
- 新增结构规则 `mobile-no-rn-alert`（拦截 apps/mobile 中 `import { Alert } from 'react-native'` 或 `Alert.alert(`），先写反例测试证明报红。
- `scripts/smoke-mobile-web.mjs` 删除 `findAlertModuleId` / `installAlertDialog` 两个 Alert 垫片函数，改为直接操作真实弹窗（`clickDialogButton` / `readDialogText` 基于 `[data-testid="confirm-dialog"]`）；新增「重置进度」断言（取消不改进度、确认后 `/api/v1/progress` 清空并弹出 `已重置`），退出登录断言仍保留（回到登录页、本地会话清空、旧 refreshToken 刷新 401）。
- 红绿证据：删掉垫片、换用真实弹窗选择器后先运行 `node scripts/smoke-mobile-web.mjs` → 前 7 项通过，重置进度报「等待超时（重置进度确认弹窗）」EXIT=1；实现 `ConfirmDialog` 并迁移后 10 项全过 EXIT=0。
- 文档：`docs/feature-map/mobile-learning.md` 补重置进度断言并改写 Alert 坑；`docs/feature-map/README.md` 待验证清单移除 Alert 与 Web 补全声调两项；`AGENTS.md` 硬约束新增 mobile-no-rn-alert。

## 16. 第八轮 U25：账号体系合并（web users 与 mobile_users 合并为一套账号与进度）

### Architect 草图（先定方案再动代码）

目标：web 的 `users` / `user_sessions` / Cookie 会话与 mobile 的 `mobile_users` / `mobile_refresh_tokens` / JWT 合并成一套账号、一套学习进度；同一账号在 web 与移动端读写同一份数据。真实库中 `users` 系与 `mobile_*` 表当前均为 0 行，数据迁移风险低，但迁移脚本仍写成通用且幂等的。

#### 1. 表结构草图（唯一事实来源仍是两个 `db.ts` 的建表 SQL，再生成 `db-schema.ts`）

统一后的表（`apps/api/src/db.ts` 与 `apps/mobile-api/src/db.ts` 都写同样的 `CREATE TABLE IF NOT EXISTS`，两个服务单独启动都能建表，共用同一 SQLite 文件）：

| 表 | 归属 | 说明 |
| --- | --- | --- |
| `users` | 统一账号 | 在原有列基础上新增 `display_name TEXT NOT NULL DEFAULT ''`；`status` 为唯一启用状态（`normal` / `disabled`）；`username` 仍由 `idx_users_username_nocase` 保证大小写不敏感唯一；`failed_attempts` / `locked_until` / `last_login_at` / `last_study_at` 两端共用 |
| `user_sessions` | web Cookie 会话 | 原样保留（`token` 主键存原始随机 hex，`user_id`、`created_at`、`expires_at`） |
| `user_refresh_tokens` | mobile refresh token | 原 `mobile_refresh_tokens` 改名，外键改挂 `users(id)`；列不变（`token_hash`、`device`、`created_at`、`expires_at`、`revoked_at`、`replaced_by`） |
| `user_lesson_completions` | 进度（已学课次） | 原 web 表；mobile 的 `mobile_lesson_completion` 并入 |
| `user_scores` | 进度（课次成绩） | 原 web 表；mobile 的 `mobile_lesson_scores.updated_at` 映射到 `at` |
| `user_cards` | 进度（Leitner 卡片） | 原 web 表；mobile 的 `mobile_cards.due_at` 映射到 `due`；`graded_at` 只写不读、DTO 也不暴露，不再保留 |

删除 `mobile_users`、`mobile_refresh_tokens`、`mobile_lesson_completion`、`mobile_lesson_scores`、`mobile_cards` 五张表的建表语句（旧库里的残留表由迁移脚本搬迁并删除）。

**会话怎么统一（选择：两张会话表都挂在同一账号上，不硬合成一张）**

- `user_sessions`：web 端 Cookie 里的会话令牌，存原始随机 hex，固定绝对过期（`config.customerSessionDays`），一个浏览器一行，登出按 token 删除。
- `user_refresh_tokens`：移动端 refresh token，只存 `sha256(token)`，30 天轮换，带 `device`、`revoked_at`、`replaced_by`，并做复用检测（旧 token 再用会吊销该用户全部 refresh token）。
- 两者令牌形态（原始值 vs 哈希）、生命周期（绝对过期 vs 轮换）和失效语义都不同；合到一张表需要额外加「令牌种类」列并在查询处分支，收益只是少一张表。选择分两张、同挂 `users(id)` 外键（`ON DELETE CASCADE`），禁用账号 / 重置密码 / 删除账号时两张表一起清。访问凭证统一指向 `users.id`：web 用 Cookie 查 `user_sessions`，mobile 用 JWT（`signAccessToken(userId)`）里的 `users.id`。

#### 2. 账号标识与密码哈希

- 账号标识：`users.id`（INTEGER 自增）是唯一账号 ID；mobile DTO 的 `AccountDto.id` 仍为 `String(user.id)`（形状不变）。用户名大小写不敏感唯一（`COLLATE NOCASE` 唯一索引），mobile 原 `idx_mobile_users_username_nocase` 语义相同。
- 显示名：`users.display_name` 为空串时回退为 `username`；web 注册写 `display_name = username`，mobile 注册写请求里的 `displayName`（缺省 `username`）。
- 密码哈希：两端早已统一用 `@viet/shared/server/password` 的 `hashPassword`（新写入格式 `scrypt$v1$<salt>$<hash>`）与 `verifyPassword`（兼容旧格式 `salt:hash` 与 `scrypt$salt$hash`）。合并后仍用同一份实现：`mobile_users.password_hash` 里的 `scrypt$salt$hash` 迁移到 `users.password_hash` 后无需改写即可登录。
- 状态：`users.status` 取代 `mobile_users.disabled`；迁移时 `disabled = 1` → `'disabled'`，否则 `'normal'`。mobile-api 登录/刷新对禁用账号仍返回 403 `account_disabled` 并吊销 refresh token。
- 注册校验保持各自接口原口径（web 用户名 4–20 位、密码 8–64 位且含字母和数字；mobile 用户名 3–32 位、密码 8–72 位），错误文案与状态码不变——不动用户可见行为；账号一旦创建，两端用同一密码都能登录。

#### 3. 进度表怎么合并

- 三张进度表统一为 web 的 `user_lesson_completions` / `user_scores` / `user_cards`，都挂 `users(id)`。
- mobile-api `/api/v1/progress` 系列接口路径、请求体、响应 DTO（`LearningProgressDto`：`completedLessonIds`、`scores[].submittedAt` ISO 字符串、`reviewCards[].dueAt` ISO 字符串）全部不变，只是读写换到统一表：`user_lesson_completions.completed_at`、`user_scores.at`、`user_cards.due`；写进度时同样更新 `users.last_study_at`。
- web `/api/account/progress` 系列接口响应（`completedLessons`、`scores{at 毫秒}`、`cards` / `sentenceCards`）不变，天然读到移动端写入的数据。
- 重置进度（web `DELETE /api/account/progress`、mobile `DELETE /api/v1/progress`）、后台客户管理的统计与删除、禁用账号吊销会话，全部作用在同一组表上，移动端账号自动出现在中后台客户列表。

#### 4. mobile-contracts 的 DTO 怎么改

- 不改字段：`AccountDto { id, username, displayName, createdAt }`、`AuthSessionDto { accessToken, refreshToken, account }`、`LearningProgressDto`、`ReviewCardDto`、`GradeReviewCardRequest/Response` 形状全部保留；变化只在语义——数据来自统一账号表与统一进度表。
- 理由：字段改名或删改会波及 apps/mobile 全部调用点却没有产品收益；本次合并的目标是存储与账号归属统一，对外两端既有契约（web 的 `/api/account/*` 与 mobile 的 `/api/v1/*`）都保持原样，不留兼容层（旧 `mobile_*` 表和相关解析器直接删除，不做双写/回退）。

#### 5. apps/mobile 的调用点怎么改

- 不需要改。`apps/mobile/src/api/endpoints.ts` 仍只调用 mobile-api 的 `/api/v1/auth/*`、`/api/v1/progress/*`，DTO 形状未变；后端合并后同一账号的进度自然与 web 互通。U26 的练习页会继续用这套 `progressApi`。

#### 6. 模块边界

- 账号/会话/进度读写逻辑仍在各自 app：`apps/api/src/accounts.ts`（`/api/account/*`）与 `apps/mobile-api/src/modules/auth.ts`、`progress.ts`（`/api/v1/*`）；共享的只有数据库客户端、密码哈希、Leitner 与生成的行类型。
- 行解析：`apps/api/src/rows.ts` 的 `UsersRow` 解析增加 `display_name`，新增 `UserRefreshTokensRow` 解析器；`apps/mobile-api/src/rows.ts` 删除 `Mobile*` 解析器，改为解析统一表（`users`、`user_refresh_tokens`、`user_lesson_completions`、`user_scores`、`user_cards`）。
- `scripts/check-db.mjs` 的 `TABLE_CHECKS` 移除五项 `mobile_*`，新增 `user_refresh_tokens`；未迁移旧库上的 `mobile_*` 表会显示「未覆盖校验」但不算失败。

#### 7. 迁移步骤（幂等脚本 `scripts/migrate-accounts.mjs`）

1. 打开目标库（`--db <path>`，或 `VIET_DB_PATH`，或默认 `apps/api/data/app.db`；真实库只允许先复制到临时副本再迁移）。
2. 若旧表不存在 → 直接输出「无需迁移」退出 0（重复执行结果一致）。
3. 建统一表（执行与 `db.ts` 相同的 `CREATE TABLE IF NOT EXISTS`，包括 `users.display_name` 列——已存在的 `users` 表若缺该列则 `ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT ''`）。
4. 把 `mobile_users` 逐行并入 `users`：username 已存在（NOCASE）则复用该 `users.id`；否则插入并得到新 id，建立 old→new 映射；`status = disabled ? 'disabled' : 'normal'`，`display_name`、`failed_attempts`、`locked_until`、`last_login_at` 一并带入。
5. 按映射复制 `mobile_refresh_tokens` → `user_refresh_tokens`（`INSERT OR IGNORE`，保留 revoked/replaced_by）、`mobile_lesson_completion` → `user_lesson_completions`、`mobile_lesson_scores` → `user_scores`（`updated_at` → `at`，`ON CONFLICT DO UPDATE` 取较新）、`mobile_cards` → `user_cards`（`due_at` → `due`，`ON CONFLICT DO UPDATE` 取较新）。
6. `DROP TABLE` 五张旧表。
7. 输出迁移行数汇总；再次运行第 2 步直接短路，结果一致。
8. 验证：测试用临时库构造含旧表数据的库跑两遍脚本断言幂等；再把真实 `apps/api/data/app.db` 只读复制到临时副本跑迁移 + `node scripts/check-db.mjs <副本>` 断言 `DB CHECK PASSED`（绝不写源库）。

### 实施结果（已落地并验证）
- 表结构：`apps/api/src/db.ts` 的 `users` 增 `display_name TEXT NOT NULL DEFAULT ''`，新增 `user_refresh_tokens`（挂 `users(id)`，存 `sha256(token)`、轮换与复用检测所需的 `revoked_at`/`replaced_by`）；`apps/mobile-api/src/db.ts` 删除五张 `mobile_*` 建表语句，改建与 api 一致的 `users` / `user_refresh_tokens` / `user_lesson_completions` / `user_scores` / `user_cards`（两个服务各自启动都能建表，同一个 SQLite 文件）。
- 类型与解析器：`node scripts/gen-db-types.mjs` 重跑，`packages/shared/src/server/db-schema.ts` 由 20 表 120 列变为 16 表 98 列；`apps/api/src/rows.ts` 增 `display_name` 与 `parseUserRefreshTokenRow`；`apps/mobile-api/src/rows.ts` 删除全部 `Mobile*` 解析器，改为解析统一表（`parseUserRow` / `parseRefreshTokenRow` / `parseCompletionRow` / `parseScoreRow` / `parseCardRow`）。
- 调用方：`apps/mobile-api/src/modules/auth.ts`（注册写 `users` 含 `display_name`、禁用判定改 `status`、refresh 查 `user_refresh_tokens`、登出吊销该用户的 refresh token）、`apps/mobile-api/src/modules/progress.ts`（读写统一三张进度表，写进度时更新 `users.last_study_at`）、`apps/api/src/accounts.ts`（注册写 `display_name`；禁用/重置密码/删除账号时一并清 `user_refresh_tokens`）。
- 迁移脚本 `scripts/migrate-accounts.mjs`（幂等）：检测旧表 → 无旧表短路输出「MIGRATE ACCOUNTS SKIPPED」→ 建统一表并给旧 `users` 补 `display_name` → 合并 `mobile_users`（同名账号复用既有 id，disabled→status='disabled'）→ 按 id 映射复制 refresh token 与三张进度表（`updated_at`→`at`、`due_at`→`due`，冲突取较新）→ 删除五张旧表 → 输出「MIGRATE ACCOUNTS PASSED」。测试 `scripts/migrate-accounts.test.mjs` 断言迁移结果与重复执行一致。
- 结构约束：新增规则 `no-legacy-mobile-tables`（源码里再出现 `mobile_users` / `mobile_cards` 等旧表名或 `Mobile*Row` 类型即报红），先写反例测试证明能报红。
- 跨端验证：`scripts/smoke-runtime.mjs` 新增断言「同一账号在 web 与 mobile-api 互通」——Web 注册的账号可在移动端登录，两端读写的 `completedLessons` 与复习卡片一致，移动端登出后旧 refresh token 刷新返回 401。
- 真实库体检：把真实 `apps/api/data/app.db` 只读复制到临时副本后迁移 → `node scripts/check-db.mjs <副本>` 输出 16 张表、2496 行、非法行 0、`DB CHECK PASSED`。

## 17. 第八轮 U26：移动端练习页（五题型 + 计分口径 + 页面级验证）

- 现状：`apps/mobile/app/(tabs)/practice.tsx` 原来是入口占位（5 张卡片链接指向自身，没有可作答的题目），移动端没有练习计分。
- 口径（主人拍板，照此实现）：一局 10 题——五句听写固定 5 句，其余四类（听词选义 / 听句选中文 / 补声调 / 中译越）每类至少 1 题、多出的 1 题随机给其中一类随机抽取；得分 = 答对数 / 总题数；答对的卡片按共享 Leitner 晋级（`good`），答错的卡片回到盒子 1（`again`）并进入待复习队列；完成一局后逐张写入统一进度表（`POST /api/v1/progress/cards/:kind/:itemId/grade`），结算页返回分数、待复习队列与「去复习」入口。
- 实现：
  - `apps/mobile/src/features/practice-session.ts`（纯函数，无 React 依赖）：`buildPracticeSession(bundle, random)` 出题（同一内容一局只出现一次；选择题带 4 个选项与正确下标；补声调题题面用 `@viet/shared/quiz` 的 `stripTones` 去调）、`isPracticeCorrect(question, submission)`（选择题比下标，输入题调用共享 `checkAnswer`：补声调 `exact`、听写与中译越 `toneless`）、`planPracticeGrades(questions, submissions)` 产出 `{ correct, total, score, grades, wrong }`。
  - `apps/mobile/app/(tabs)/practice.tsx`：首页保留 5 类题型卡片（标明 `每局 5 题` / `每局 1～2 题`）与「开始一局练习（10 题）」；答题页有题头 `题型 · 第 N / 10 题`、听题喇叭、选项或输入框、每题对错反馈与正确答案；结算页显示 `答对 X / 10 题`、`得分 Y%`、`待复习队列（错题数）` 与「去复习 / 再来一局 / 返回练习首页」，并通过 `useLearning().gradeCard` 把每张卡的 `good`/`again` 写入进度。
- 验证：
  - 单测 `apps/mobile/src/features/practice-session.test.mjs`（5 项）：20 个随机种子下一局都是 10 题、听写 5 句、五类齐全、内容不重复；选项与补声调题面；作答判定复用共享判分（补声调不写声调判错、听写与中译越接受不带声调）；计分口径（得分 = 答对数 / 总题数、答对 `good` / 答错 `again`、未作答按答错）。
  - 页面级 `scripts/smoke-mobile-web.mjs` 新增断言「练习一局 10 题」：先把全部词句卡推到盒子 1 以上 → 页面上开始一局并逐题作答 10 题（选择题按题卡 id 从内容里取正确释义选对，输入题故意输入 `xin loi` 答错）→ 断言五种题型都出现、每题有对错反馈与正确答案、结算页 `答对 X / 10 题` 与 `得分 Y%` 和实测答对数一致、待复习队列条数 = 答错数、`/api/v1/progress` 的盒位答对晋级一级 / 答错回到盒子 1、点「去复习」进入复习页。实测通过「答对 3/10（30%）/ 5 类题型全出现 / 待复习 7 张 / 盒位与答对记录一致」。
  - 练习 tab 渲染断言同步为「每局 5 题 / 每局 1～2 题 / 开始一局练习（10 题）」。
- 已知限制：待复习队列里的错题卡回到盒子 1 后 `dueAt = 现在 + 1 天`（共享 Leitner 口径），所以当天在「复习」tab 不会立即出现（复习 tab 只列到期的已有卡与从未学过的条目的新卡）；结算页「去复习」按钮进入复习页，错题明细在结算页的待复习队列里。

## 18. 第八轮 U28：Web 练习题库改为实时读取后台内容

- 问题：`/practice` 与课次练习页直接 import 静态内容模块（`apps/web/src/content/vocab` / `sentences` / `curriculum`，实际是 `@viet/shared` 的 `let` 活绑定）。虽然 `apps/web/src/App.tsx` 启动时 `hydrateContent()` 会用 `GET /api/content` 的返回值覆盖这些活绑定，但存在两个缺口：① SPA 内跳转进练习页不会重新拉取内容，后台改完内容要整页刷新才生效；② `hydrateContent()` 失败时静默保留静态常量，让人误以为后台内容生效了。移动端本来就调 `/api/v1/content`（同一份 SQLite 内容），无差异。
- 实现：
  - `apps/web/src/lib/liveContent.ts`（纯函数，无 React/无 apiBase 依赖）：`parseLiveContent(payload: unknown)` 校验 `/api/content` 返回形状（缺少词条/句子/发音数据抛中文错误），`fetchLiveContent(url)` 用 `cache: 'no-store'` 请求并在非 2xx 抛 `内容接口返回 ${status}`；`isEmptyContent`、`lessonOfContent`、`unitOfLessonInContent`、`nextLessonInContent`、`sentencesOfLessonInContent`、`exercisesOfLessonInContent` 从接口数据计算，替代静态内容函数。
  - `apps/web/src/lib/useLiveContent.ts`：`useLiveContent()` 返回 `{ status: 'loading' | 'ready' | 'error', content, error, reload }`，每次挂载（进入练习页）都重新拉取；失败时 `content = null`，不回退静态常量。
  - `apps/web/src/pages/PracticePage.tsx`：出题函数改为接收接口来的 `vocab` / `sentences`；三态 UI——加载中「正在加载练习题…」、失败「练习题加载失败」+ 错误文案 + 「重试」、词句都为空「题库还是空的」；题型候选为空时显示「这个题型暂时没有题目」。
  - `apps/web/src/pages/LessonPracticePage.tsx` 与 `apps/web/src/components/SentencePractice.tsx`：课次练习页改用 `useLiveContent` 取课次/单元/下一课/句子练习，`SentencePractice` 的 props 由 `lessonId` 改为 `sentences: Sentence[]`，不再直接读静态内容模块。
  - 结构检查新增规则 `web-practice-live-content`（第 15 条）：上述三个练习链路文件出现对 `../content/vocab|sentences|curriculum` 或 `@viet/shared/vocab|sentences|curriculum` 的 import 即报红；反例测试先红后绿。
  - 保留的静态引用（记账，不在练习链路）：`AdventureMap` / `CurriculumPage` / `UnitPage` / `HomePage` / `LessonPage`（课程浏览）、`VocabularyPage`（词汇页）、`ReviewPage` 与 `SentenceSection`（复习与课次句子区）、`ProgressPage` / `Layout`（进度与导航到期数）仍读启动时 `hydrateContent()` 写入的同一份内容绑定；静态常量本身继续作为 api 种子（`apps/api/src/seed.ts`）与上述页面在 API 不可用时的兜底，未删除。
- 验证：
  - `npm test -w @viet/web`：`apps/web/src/lib/liveContent.test.mjs` 4 项（接口 500 抛错不回退、结构非法抛错、合法内容与空态判定、课次筛选与导航计算），web 测试 12/12 通过。
  - `node scripts/smoke-pages.mjs live-content`（先红：旧代码报「等待超时（课次练习页出现后台刚改的句子）」）：4 项全过——① 直接改临时库句子表后从 `/learn` 经 SPA 跳转进课次练习页（不刷新整页）出现并作答新句子；② 把词表裁剪为唯一新词「实时词条」后 `/practice` 出现该词并输入去调拼音判对；③ 清空词句后显示「题库还是空的」且无题目；④ 停掉 api 后显示「练习题加载失败」+「重试」且无题目。
  - 结构检查反例测试先红 1 fail → `node --test scripts/check-structure.test.mjs` 21/21 通过；`node scripts/check-structure.mjs` 15 条规则 135 个文件 0 违例。
  - `bash scripts/verify.sh` 全绿末行 `VERIFY PASSED`。
- 选择与理由：
  - 练习链路不依赖 `hydrateContent()` 的全局状态，而是自带取数 hook 每次进入重新拉取——这样 SPA 内跳转也能拿到后台最新内容，且错误态/空态可区分，不会被全局兜底掩盖。
  - 不删除静态内容常量：`apps/api/src/seed.ts` 仍以它为种子，其他页面也仍依赖启动时 hydrate 的绑定；按主人要求「旧的静态常量在练习链路不再使用后删除或降级」——在练习链路已完全不再引用，并用结构规则钉死。

## 19. 第九轮：CI 的 Node 版本口径与 `node --test` 目录写法

- CI 事实：`.github/workflows/ci.yml` 用 `actions/setup-node@v4` + `node-version: 24`（Run 50822368670 日志：node v24.24.0、npm 11.21.3）；本机是 Node v26.13.0。`package.json` 的 `engines.node` 原为 `>=22.5`。
- 真实失败：CI 的 verify 步骤在 `@viet/mobile` 的 test 步骤报错 `Error: Cannot find module '/home/runner/work/vietnamese-learning/vietnamese-learning/apps/mobile/src'`。根因不是「CI 没钉 Node 版本」，而是 `apps/mobile` 的 test 脚本用了目录形式 `node --test src`：Node 24 把位置参数当模块入口解析（报 Cannot find module），Node 26 才把目录当测试目录递归扫描。**本机 Node 26 跑绿掩盖了这个差异**，是第一次「证据说话」。
- 修法（全仓统一，不只修一处）：
  - `apps/mobile/package.json`：`node --test src` → `node --test "src/**/*.test.mjs"`（引号包住整串，由 Node 自己展开 glob；`node --test` 的 glob 展开在 Node 24 / 26 上行为一致）。
  - 其它包的 test 脚本与 `scripts/verify.sh` 里的 `node --test scripts/*.test.mjs` 一并改成引号 glob，避免依赖 shell 展开（shell 与 Node 的展开规则不同）：`apps/api`、`apps/mobile-api`（`node --import tsx --test "test/*.test.mjs"`）、`apps/web`（`"src/lib/*.test.mjs"`）、`packages/mobile-contracts`（`tsx --test "src/*.test.ts"`）、`packages/shared`（`tsx --test "src/*.test.ts" "src/server/*.test.ts"`）。
  - `engines.node`：`>=22.5` → `>=22.18.0`。理由：无标志的 TypeScript 类型擦除（移动端 `.mjs` 测试直接 import `.ts`）需要 Node >= 22.18，`node:sqlite` 解除实验标志需要 >= 22.13；CI 固定的 24 满足该下界，CI 版本与 engines 现在一致（CI 24 落在 `>=22.18.0` 区间内）。
- 验证：
  - 复现：`node24 --test src`（在 `apps/mobile`）→ `Error: Cannot find module '.../apps/mobile/src'`；改后 `node24 --test "src/**/*.test.mjs"` → 6/6 通过；Node 26 同一命令同样 6/6。
  - 整链：`PATH=/tmp/node24/node_modules/node/bin:$PATH bash scripts/verify.sh`（node v24.24.0，等于 CI 版本）全绿，末行 `VERIFY PASSED`；Node 26 本机同样全绿。
- 防回归：新增结构规则 `test-scripts-use-glob`（第 16 条）——扫描所有 `package.json` 的 `scripts` 里含 `--test` 的命令与 `scripts/verify.sh` 的 `node --test` 调用，只要位置参数不含通配符（`*` `?` `[`）就报红（目录写法会在 Node 24 挂掉）；反例测试先红 1 fail → 22/22 绿。
- CI 改成版本矩阵：`.github/workflows/ci.yml` 的 verify job 改为 `strategy.matrix.node: [24, 26]`，job 名带 `verify (node ${{ matrix.node }})`，`fail-fast: false`（一个版本红了不取消另一个，便于对比）。两个 job 跑在不同 runner 上互不干扰；仓库内的 smoke 脚本都用 `freePort()` 取随机端口（`scripts/lib.mjs` 的 `server.listen(0)`、`smoke-web/smoke-pages/smoke-mobile-web` 的 sitePort），同一 job 内顺序执行也不抢端口。顺手修掉同文件里 `cancel-in-progress true` 漏冒号（原本不是合法键）。
- 写入 AGENTS.md 的坑：test 脚本用显式 glob、不要传目录；改完必须在 Node 24 与 26 上各跑一次。

## 20. 第十一轮：CI 浅克隆导致依赖 git 历史的测试失败

- 现象：CI Run 50827214345，node 24 与 node 26 两个矩阵 job 在同一步失败：
  `✖ mobile-api-uses-contracts 能抓出改造前的历史 content.ts`
  `Error: Command failed: git -C ... show 7cc859b:apps/mobile-api/src/modules/content.ts`
  `fatal: invalid object name '7cc859b'.`（status: 128）。
- 根因：`actions/checkout@v4` 默认浅克隆（`fetch-depth: 1`），工作区里只有最新一个提交，`7cc859b` 这个历史对象根本不存在；本地 worktree 有完整历史，所以这项测试一直是绿的——**本地绿 ≠ CI 绿**，与第九轮 `node --test src` 同一类问题（测试依赖了 CI 环境不提供的条件）。
- 全仓扫描：`grep -rn "git show|git log|git rev-parse|git cat-file" scripts/ apps/*/test packages/*/src apps/*/src` 全仓只有一处命中（就是这条测试）；再扫 scripts/、各 `package.json`、CI workflow 里的 `git` 字样，唯一的其它命中是 `scripts/control-viet.mjs` 里跳过目录名 `.git`。结论：除这一处外没有别的历史依赖。
- 主修法：把「改造前那份 content.ts」固化成仓库夹具 `scripts/fixtures/legacy-mobile-api-content.ts`（内容就是 `7cc859b` 的原文，前面加 4 行来源说明：历史快照、故意保留本地重抄 DTO 与 `type Row = any`、为什么固定成文件、不是源码不要照着改），测试改为 `fs.readFileSync(path.join(ROOT, 'scripts/fixtures/legacy-mobile-api-content.ts'))` 读夹具，不再执行 git 命令。任何 clone 深度下都成立，也不受历史重写影响。
- 防回归（把 CI 暴露的问题变成以后不会犯的检查）：新增结构规则 `no-git-history-in-tests`（第 17 条）——扫描 `scripts/`、`apps/`、`packages/` 下的 `.mjs/.js/.ts/.tsx`，出现 `git show` / `git log` / `git cat-file` / `git rev-list` / `git blame` / `git diff-tree` 即报红（规则定义文件 `scripts/check-structure.mjs` 与其测试文件自身除外，避免自指）。反例测试先红 1 fail → 23/23 绿。
- `fetch-depth: 0` 的取舍：**不加**。扫完全仓确认没有别的历史依赖后，为了「将来也许要对比历史」让每次 CI 都拉全量历史不划算（克隆时间与带宽随历史增长）；将来真需要时按夹具方式补一份样本即可，规则也已经把这条路堵死成「必须固化成夹具」。
- 验证：Node 26 与 Node 24 各跑一次完整 `bash scripts/verify.sh`，两版末行都是 `VERIFY PASSED`。

## 21. 第十二轮：CI 并发写 SQLite 导致 `database is locked`

- 现象：CI Run 50829220696，node 24 通过、node 26 失败（同一个信号：本地绿、CI 红，这次是竞态，node 24 恰好赢了）。失败点在 `verify.sh` 最后一步 mobile web smoke 里 api 进程自己退出、退出码 1：
  `Error: api 提前退出：apps/api/dist/index.js:27 db.exec(...)` / `Error: database is locked  code: 'ERR_SQLITE_ERROR', errcode: 5`。
- 根因确认（不是猜测）：
  1. `scripts/smoke-mobile-web.mjs` 里 api 与 mobile-api 的两处 `startProcess` 连着写，两个进程**同时**启动，且共用同一个 `DATA_DIR` → 同一个 `app.db` 文件；
  2. `packages/shared/src/server/db.ts` 的 `createDbClient` 只做 `new DatabaseSync(path)`，没有设置 `busy_timeout`（默认 0）→ 别人持有写锁时立刻 `SQLITE_BUSY`，不等待；
  3. 两个进程启动时都跑自己的建表/初始化 SQL（`apps/api/src/db.ts` 与 `apps/mobile-api/src/db.ts` 里的 `db.exec`），于是并发争同一个文件的写锁，谁输谁 `SQLITE_BUSY`——纯竞态，本地一般也是赢的那一方，所以本地一直是绿的。
- 治本：`createDbClient` 打开连接后、任何读写之前执行 `PRAGMA busy_timeout = 5000`（`DEFAULT_BUSY_TIMEOUT_MS`，可按连接覆盖）。已确认 `apps/api/src/db.ts` 与 `apps/mobile-api/src/db.ts` 都走这一个共享实现，没有自己 `new DatabaseSync`。
- 治标：`scripts/smoke-mobile-web.mjs` 改成串行启动——先起 api 并等它 HTTP 就绪，再起 mobile-api（仍共用同一个 `DATA_DIR`，覆盖「两个服务共享一个库」这个真实场景）。`scripts/smoke-runtime.mjs` 本来就是串行（先 api 后 mobile-api），`scripts/smoke-web.mjs` 与 `scripts/smoke-pages.mjs` 只启动 api，无需改动。
- 防回归：
  - `packages/shared/src/server/db.test.ts` 新增两条：① 连接确实带 `busy_timeout`（`PRAGMA busy_timeout` 读回 5000，自定义值 1234 也生效）；② 真并发用例：子进程 `BEGIN IMMEDIATE` 持有写锁 800ms，主进程立刻写——必须阻塞等待（耗时 ≥ 300ms）后成功，而不是抛 `SQLITE_BUSY`。去掉 `PRAGMA` 时这条测试报 `Error: database is locked code: 'ERR_SQLITE_ERROR'`（红），加回即绿。
  - 新增结构规则 `db-client-single-source`（第 18 条）：`apps/`、`packages/`、`scripts/` 里出现 `new DatabaseSync` 或 `from 'node:sqlite'` 即报红（唯一例外 `packages/shared/src/server/db.ts`），防止以后有人绕过 `createDbClient` 也就绕过了 `busy_timeout`。为此把 9 个脚本/测试文件里的直连改成 `createDbClient`（`scripts/check-db.mjs` 等只读场景用 `createDbClient(path, { readOnly: true })`）。
- 验证：
  - 临时把 mobile web smoke 改回**并发启动**跑一轮（跑完还原）：11 项检查全过、无 `database is locked`；串行启动同样 11 项全过。
  - 负对照：临时去掉 `PRAGMA busy_timeout` 并重建 dist 后再并发启动，锁竞争没有稳定复现（竞态本来就看谁先拿到锁），所以以单元测试层的确定性用例（上面第 ② 条）作为「没有 busy_timeout 就会报错」的证据。
  - Node 26 与 Node 24 各跑一次完整 `bash scripts/verify.sh`，两版末行都是 `VERIFY PASSED`。

## 22. 第十三轮：每个 AI 会话自动使用独立 git worktree（会话隔离）

- 背景：主工作区 `/Users/qin.qin/orca/vietnamese-learning`（main 分支）上有 4 个 claude 会话同时共享同一个检出，一边改代码一边跑全量验证，互相踩。主人明确要求：加机制让每个会话自动用独立 worktree。对应 pstack 原则 separate-before-serializing-shared-state（先消除共享可变状态，只在合并边界串行化）与 instructions-and-conventions-are-not-concurrency-control（不能只写一段 AGENTS.md 文字就完事，必须有结构性强制）。本项目只有一个使用者（主人本人），明确不做多用户锁 / 会话协调中心之类的过度设计。
- 方案（三层，机器可检 + 运行时强制 + 文档约定）：
  1. 会话入口脚本 `scripts/session-start.mjs`（Node 内置模块，无新依赖）：`node scripts/session-start.mjs <任务名> [--base origin/main] [--agent claude|none] [--prompt '...'] [--install] [--dry-run]`。校验仓库根、任务名转 slug、无同名 worktree/分支；`git fetch origin` 后以 `origin/main` 为基创建 worktree，路径 `<repo父目录>/workspaces/<repo名>/<slug>`、分支 `session/<slug>`；默认只打印进入方式（cd + 建议命令），`--agent claude` 时才 detached spawn 启动 claude（日志落 `<worktree>/.session-claude.log`，打印 pid 与日志路径）；`--dry-run` 只打印将执行的命令；检测到 Orca CLI 可用时额外打印等价 `orca worktree create ...` 推荐命令。
  2. 注册表与清理：`scripts/session-list.mjs`（列出所有 `session/*` worktree 的路径、分支、HEAD、是否脏、最后提交时间、是否已并入 main），`scripts/session-clean.mjs`（只删「已合并进 main 且工作区干净」的，其余跳过并说明原因；默认 dry-run，`--apply` 才真删；不删当前所在 worktree）。
  3. 结构性强制：`bash scripts/verify.sh` 第一步跑 `node scripts/session-guard.mjs`——`git rev-parse --abbrev-ref HEAD` 为 `main` 且 `git status --porcelain` 非空即 FAIL 并提示开独立会话。区分「main 上干净地跑验证」（允许，主人只读验证）与「main 上带脏改动跑验证」（禁止）。豁免：CI 的 detached HEAD 本就不触发，CI workflow 显式设 `VIET_ALLOW_SHARED_MAIN=1`；主人确需临时在主检出验证时也可显式 `VIET_ALLOW_SHARED_MAIN=1`。
- 取舍（判断「main 带脏即 FAIL」是否误伤）：默认按任务要求实现，因为 ① 主检出本来就只应用于合并与只读查看，带脏改动跑全量验证正是要消灭的互踩场景；② 干净验证、独立 worktree、CI、显式豁免四条路都畅通，不会卡住正常流程；③ `VIET_ALLOW_SHARED_MAIN=1` 提供了随时可突破的口子，误伤成本很低。判定逻辑抽成纯函数 `evaluateSharedMainGuard({branch, dirty, allow})`，先用反例测试锁定「main+脏→FAIL、main+净→允许、非 main→允许、detached HEAD→允许、allow→允许」五条再实现。
- 结构规则第 19 条 `session-isolation-enforced`：静态检查 verify.sh 已调用 session-guard、四个 session 脚本齐备、CI workflow 显式设了豁免变量、AGENTS.md 有「会话隔离」小节。为此把 `no-git-history-in-tests` 的 skip 集合加上四个 session 脚本（它们读 `git log`/`git merge-base` 是 worktree 管理的功能，不是测试依赖历史对象）。
- 文档：AGENTS.md 增补「会话隔离（硬规则）」小节；本节记录背景、方案、取舍、验证。
- 验证：见 decisions.tsv 第十三轮行与本任务报告——session-start 的 dry-run / 真实创建 / 重复创建报错、session-list、session-clean 的 dry-run 都真跑；Node 24 与 Node 26 各跑一次 `bash scripts/verify.sh` 全绿；真实创建的测试 worktree 用完清理，不留垃圾。

## 23. 第十四轮：Chrome 已输出 DOM 时的 web smoke 环境抖动

- 对照：rebase 后的 `045552f` 与纯 `origin/main`（`1433603`）各连续跑 3 次 `node scripts/smoke-web.mjs`，均在 load average 28–31 下通过；原失败是已拿到完整 admin DOM，却因 Chrome 退出码 2 与 `Teardown watchdog expired; recording dump and terminating.` 被抛错。判定为环境抖动，不是 rebase 引入的页面回归。
- 修复：`scripts/smoke-web.mjs` 的 `dumpDom` 对每次调用最多尝试 3 次。即使 Chrome 非零退出，只要 stdout 是完整 DOM（`<html>` 至末尾 `</html>`，无 Chrome `ERR_*` 错误页标记）就继续交给原有页面断言；DOM 为空、截断或错误页仍失败并重试，3 次后抛错。每次重试使用独立 Chrome profile，避免前次进程影响下次运行。
- 检出能力不降低：web 首页仍必须出现品牌、访客入口、复习入口、声调入口和来自真实 API 的单元/课次标题；admin 登录页仍必须出现品牌标题。`scripts/smoke-web.test.mjs` 覆盖「非零退出但完整 DOM 成功」「截断/空白/错误页失败」「有限重试后成功」「正常退出但截断仍失败」。
