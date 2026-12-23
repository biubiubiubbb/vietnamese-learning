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
| 词汇学习 | `docs/feature-map/vocabulary.md` | `node scripts/smoke-pages.mjs vocabulary` | 有 |
| 句子练习 | `docs/feature-map/sentence-practice.md` | `node scripts/smoke-pages.mjs lesson-practice` | 有 |
| 发音与字母 | `docs/feature-map/pronunciation.md` | `node scripts/smoke-pages.mjs pronunciation` | 有 |
| 音频 | `docs/feature-map/audio.md` | `node scripts/smoke-runtime.mjs` | 有 |
| 复习与 Leitner 进度 | `docs/feature-map/review-leitner.md` | `npm test -w @viet/shared`、`node scripts/smoke-runtime.mjs` | 有 |
| Web 练习 | `docs/feature-map/web-practice.md` | `npm test -w @viet/web`、`node scripts/smoke-pages.mjs practice`、`node scripts/smoke-pages.mjs live-content` | 有 |
| Admin 后台编辑 | `docs/feature-map/admin-backend.md` | `node scripts/smoke-admin.mjs`、`node scripts/smoke-runtime.mjs`、`node scripts/smoke-web.mjs`、`npm test -w @viet/api` | 有 |
| 账号登录与注册 | `docs/feature-map/account-auth.md` | `node scripts/smoke-pages.mjs account`、`node scripts/smoke-runtime.mjs` | 有 |
| 中越翻译 | `docs/feature-map/translation.md` | `node scripts/smoke-pages.mjs translation` | 有 |
| 移动端学习流程 | `docs/feature-map/mobile-learning.md` | `node scripts/smoke-mobile-web.mjs`、`npm test -w @viet/mobile` | 有 |
| 移动端 API | `docs/feature-map/mobile-api.md` | `node scripts/smoke-runtime.mjs`、`npm test -w @viet/mobile-api` | 有 |

## 统计

- 功能页总数：12
- 有自动验证：12（全部功能页）
- 无自动验证：0
- 自动验证覆盖率：12 / 12 = 100%（实时数字用 `node scripts/feature-map-coverage.mjs` 查看）

## 待验证清单（给主人的待办）

功能地图中已没有标记 `自动验证：无` 的功能页。以下是页面内尚未覆盖的细项，按优先级排列：

1. **音频真实发声与真实麦克风录音**：所有页面 smoke 只断言音频播放按钮存在/进入播放态、音频索引与字节可访问，不验证真实发声，也不驱动麦克风录音（无头 Chrome 无语音设备）。
2. **其他页面的视觉/响应式与浏览器兼容**：当前只覆盖 Chromium 无头渲染。

## 验证工具速查

- `bash scripts/verify.sh`：全量验证（typecheck、单测、build、preflight dev、只读数据库体检、结构检查、功能地图覆盖率、runtime smoke、web smoke）。
- `node scripts/control-viet.mjs doctor`：检查依赖、端口占用、构建产物新鲜度。
- `node scripts/control-viet.mjs smoke runtime` / `node scripts/control-viet.mjs smoke web`：单独跑某个 smoke 组。
- `node scripts/smoke-pages.mjs [account|practice|vocabulary|lesson-practice|pronunciation|live-content|translation|responsive]`：无头 Chrome 交互式页面断言（`/practice`、`/vocabulary`、课次练习、`/pronunciation`、练习题库实时读取后台内容）。
- `node scripts/smoke-admin.mjs`：后台真实管理员登录、九项导航、词条编辑弹窗与键盘焦点、音频生成确认、390px 抽屉导航和表格横向滚动；使用独立临时数据库。
- `node scripts/smoke-mobile-web.mjs`：Expo web 导出 + 无头 Chrome 驱动移动端页面（登录 → 注册 → 首页 → 学习地图 → 课次 → 练习 tab/音频 → 复习 → 练习一局 10 题 → 我的 → 重置进度 → 退出登录）。
- `node scripts/control-viet.mjs db`：只读数据库体检（`scripts/check-db.mjs`）。
- `node scripts/preflight.mjs`：部署前生产配置检查。
