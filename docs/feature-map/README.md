# Feature Map（功能地图）

按用户可见功能组织的一页式验证地图：每个功能一页，写清「这是什么、有哪些子功能、用户怎么走、用什么命令验证、哪里容易踩坑」。

## 怎么用

- 想知道某个功能怎么验证：先看下面表格定位页面，再打开对应 md 的「验证入口」小节，直接复制命令运行（在仓库根目录执行）。
- 新增功能或改动验证方式：同步更新对应页面与下表；每页「验证入口」里的脚本/文件路径必须是真实存在的路径（`node scripts/check-structure.mjs` 会检查）。
- 每页「验证入口」第一行标记 `自动验证：有` 或 `自动验证：无`；`node scripts/feature-map-coverage.mjs` 会据此统计覆盖率并列出待验证清单。
- 统一结构：`## 这个功能是什么` / `## 子功能` / `## 用户路径` / `## 验证入口` / `## 坑`。
- 全量验证入口是 `bash scripts/verify.sh`；起停本地服务与常用命令见 `.claude/skills/verify-viet/SKILL.md` 与 `scripts/control-viet.mjs`。

## 功能清单

| 功能 | 页面文件 | 验证入口 | 是否有自动验证 |
| --- | --- | --- | --- |
| 单元与课程浏览 | `docs/feature-map/curriculum.md` | `node scripts/smoke-runtime.mjs`、`node scripts/smoke-web.mjs` | 有 |
| 词汇学习 | `docs/feature-map/vocabulary.md` | `node scripts/smoke-runtime.mjs`（仅数据层） | 无 |
| 句子练习 | `docs/feature-map/sentence-practice.md` | `node scripts/smoke-runtime.mjs`（仅内容/分块） | 无 |
| 发音与字母 | `docs/feature-map/pronunciation.md` | `node scripts/smoke-runtime.mjs`（仅数据层） | 无 |
| 音频 | `docs/feature-map/audio.md` | `node scripts/smoke-runtime.mjs` | 有 |
| 复习与 Leitner 进度 | `docs/feature-map/review-leitner.md` | `npm test -w @viet/shared`、`node scripts/smoke-runtime.mjs` | 有 |
| Web 练习 | `docs/feature-map/web-practice.md` | 无直接入口（进度写入由 `node scripts/smoke-runtime.mjs` 覆盖） | 无 |
| Admin 后台编辑 | `docs/feature-map/admin-backend.md` | `node scripts/smoke-runtime.mjs`、`node scripts/smoke-web.mjs`、`npm test -w @viet/api` | 有 |
| 账号登录与注册 | `docs/feature-map/account-auth.md` | `node scripts/smoke-runtime.mjs`、`npm test -w @viet/api`、`npm test -w @viet/mobile-api` | 有 |
| 移动端学习流程 | `docs/feature-map/mobile-learning.md` | 无直接入口（仅 `npm run typecheck -w @viet/mobile`） | 无 |
| 移动端 API | `docs/feature-map/mobile-api.md` | `node scripts/smoke-runtime.mjs`、`npm test -w @viet/mobile-api` | 有 |

## 统计

- 功能页总数：11
- 有自动验证：6（`curriculum`、`audio`、`review-leitner`、`admin-backend`、`account-auth`、`mobile-api`）
- 无自动验证：5（`vocabulary`、`sentence-practice`、`pronunciation`、`web-practice`、`mobile-learning`）
- 自动验证覆盖率：6 / 11 = 55%（实时数字用 `node scripts/feature-map-coverage.mjs` 查看）

## 待验证清单（给主人的待办）

按优先级排列，每一项都写清缺什么：

1. **Web 练习判分与页面交互**（`web-practice.md`）：缺 `apps/web/src/lib/quiz.ts` 的单测（`stripTones` / `checkAnswer` / `normalizeAnswer` 边界），以及 `/practice` 五种题型（`listen-word`、`listen-sentence`、`dictation`、`untoned`、`translate`）的渲染或端到端断言。
2. **词汇页 UI**（`vocabulary.md`）：缺 `/vocabulary` 的搜索过滤、词条详情展开与「去复习」跳转的自动断言（现有只覆盖词条数据自洽）。
3. **句子练习与影子跟读 UI**（`sentence-practice.md`）：缺 `/lesson/:lessonId/practice` 的答题、对错反馈、完成页断言，以及麦克风权限降级路径的验证。
4. **发音页 UI**（`pronunciation.md`）：缺 `/pronunciation` 六个声调、29 个字母、易混音、标调规则区块的渲染断言（现有只覆盖接口数据）。
5. **移动端 App 界面**（`mobile-learning.md`）：缺 Expo 页面级自动化测试（登录 → 首页 → 学习地图 → 课次 → 复习 → 我的 的渲染/交互），目前只能人工在模拟器按用户路径检查；后端契约已由 `node scripts/smoke-runtime.mjs` 覆盖。

## 验证工具速查

- `bash scripts/verify.sh`：全量验证（typecheck、单测、build、preflight dev、只读数据库体检、结构检查、功能地图覆盖率、runtime smoke、web smoke）。
- `node scripts/control-viet.mjs doctor`：检查依赖、端口占用、构建产物新鲜度。
- `node scripts/control-viet.mjs smoke runtime` / `node scripts/control-viet.mjs smoke web`：单独跑某个 smoke 组。
- `node scripts/control-viet.mjs db`：只读数据库体检（`scripts/check-db.mjs`）。
- `node scripts/preflight.mjs`：部署前生产配置检查。
