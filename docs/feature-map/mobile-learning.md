# 移动端学习流程

## 这个功能是什么

Expo 客户端的学习主流程：登录/注册 → 首页继续学习与今日待复习 → 学习地图 → 课次学习 → 练习一局 10 题 → 复习卡评分 → 我的页进度与播放偏好。

## 子功能

- 登录 / 注册：`apps/mobile/app/(auth)/login.tsx`、`register.tsx`。
- 首页 `apps/mobile/app/(tabs)/index.tsx`：问候、继续学习卡片（当前单元/课次/目标）、今日待复习。
- 学习地图 `apps/mobile/app/(tabs)/learn.tsx`：单元进度与课次节点。
- 课次页 `apps/mobile/app/lesson/[lessonId].tsx`：本课目标、听对话（分角色朗读）、语法贴士。
- 练习 `apps/mobile/app/(tabs)/practice.tsx`：五种题型（听词选义 / 听句选中文 / 五句听写 / 补声调 / 中译越）入口与高频词预览；点「开始一局练习（10 题）」进入一局 10 题（听写固定 5 句 + 其余四类随机补足），出题与计分在 `apps/mobile/src/features/practice-session.ts`，判分复用 `@viet/shared/quiz`（补声调 `exact`，听写/中译越 `toneless`，选择题比选项下标）；一局结束显示得分（答对数 / 总题数）、待复习队列与「去复习」入口，并把每张卡片按 `good`/`again` 写入统一进度表。
- 复习 `apps/mobile/app/(tabs)/review.tsx`：词汇/句子卡片翻面与 again/good 评分（乐观更新走 `gradeReviewCard` + `orderReviewItems`）。
- 我的 `apps/mobile/app/(tabs)/profile.tsx`：完成课次、待复习、正确率、按单元进度、播放偏好、退出登录。
- 数据层 `apps/mobile/src/features/learning.tsx`、`session.tsx`、`audio.tsx`，接口客户端 `apps/mobile/src/api/client.ts`。

## 用户路径

1. 打开 App → 无会话进 `/(auth)/login`，登录或注册后进 `/(tabs)` 首页。
2. 首页点「继续 →」进入 `/lesson/[lessonId]`，看对话与语法。
3. 切到「学习」tab 看学习地图，点课次进入学习。
4. 切到「练习」tab 看题型入口与高频词预览，点「开始一局练习（10 题）」逐题作答：选择题点选项，输入题写越南语后点「提交」，每题有对错反馈与正确答案，答完 10 题看结算、待复习队列并点「去复习」。
5. 切到「复习」tab 选词汇或句子，翻卡后点 again / good。
6. 切到「我的」tab 查看统计与播放偏好，点「退出」回登录页。

## 验证入口

- 自动验证：有。
- `node scripts/smoke-mobile-web.mjs` — 用 Expo 官方 web 导出 + 无头 Chrome 跑移动端页面级流程（`expo export --clear --platform web` 并注入 `EXPO_PUBLIC_API_URL` 指向临时 mobile-api；临时 api + mobile-api 共用临时 DATA_DIR，mobile-api 的 `CORS_ORIGINS` 放行静态站来源；两个服务**串行启动**：先起 api 并等它 HTTP 就绪再起 mobile-api，共用同一个 `app.db` 时并发启动会争写锁）：
  - 未登录访问首页重定向到登录页（`欢迎回来`、`越语学堂`、`出发学习`）；
  - 点「还没有账号？去注册」填用户名/密码/昵称注册 → 首页显示 `你好，网页同学`、`今日待复习`、`继续学习`、当前单元与 `第 1 课 · 课次标题`；
  - 首页发音热身回归：显示 `发音热身 · ngang 平声` 与 `tone.example.vi` / `tone.example.zh`（如 `ba` / `(三 / 爸爸)`），且页面不含兜底文案 `Xin chào`；
  - 学习 tab：学习地图显示 `第 1 站`、单元标题、课次标题与 `进行中`；
  - 点课次进入课次页：显示 `本课目标`、`听对话`/`语法贴士`、`本课新词`；
  - 练习 tab：显示 `掌握得怎么样？换个方式检验一下。`、5 类题型（`听词选义` / `听句选中文` / `五句听写` / `补声调` / `中译越`）、`每局 5 题`（听写）与 4 处 `每局 1～2 题`、`开始一局练习（10 题）`、`答题小抄`（`输入越南语时，可以不带声调，如「xin chao」也能判对。`）、`高频词抢先练` 与前 5 个词条的越南语/中文；
  - 练习一局 10 题：先用进度接口把全部词句卡推到盒子 1 以上，再在页面上点「开始一局练习（10 题）」逐题作答 10 题（选择题按题卡 id 从 `/api/content` 找正确释义并选对，输入题故意输入 `xin loi` 答错），断言题头显示 `第 N / 10 题`、五种题型都出现、每题有 `✓ 答对了` / `✗ 答错了` 与 `正确答案：` 反馈；结算页 `[data-testid="practice-score"]` 显示 `答对 X / 10 题`、`得分 Y%` 与答对数一致，`待复习队列（10 - X）` 列出全部答错卡片（`[data-testid="practice-review-item"]` 数量一致）；`/api/v1/progress` 里本局每张卡的盒位：答对晋级一级（`min(原盒位 + 1, 5)`）、答错回到盒子 1；点「去复习」能进入复习页；
  - 音频：练习页存在播放按钮（`[aria-label="播放越南语发音"]`，≥5 个），点击首个按钮后进入播放态（背景色变为 `rgb(201, 79, 31)`）；另用独立登录拿 access token 请求 `/api/v1/audio/index` 取首个音频路径，再取音频字节断言 200 且 >1000 字节——不断言真实发声（无头 Chrome 没有声卡）；
  - 复习 tab：`剩 20 张` 卡片，点卡片翻面出现 `释义` / `记得住吗？`，点「记住了」后变为 `剩 19 张`；
  - 我的 tab：显示 `@smoke_mobile_web`、`按单元进度` 与 `已完成课次` / `今日待复习` / `平均正确率` 统计；
  - 重置进度：点我的页「重置全部学习进度」→ 自绘确认弹窗（`[data-testid="confirm-dialog"]`，标题 `重置全部学习进度`、文案 `将清空已完成的课程、成绩与全部复习卡片，此操作不可恢复。确定要重置吗？`）→ 点「再想想」关闭弹窗、`/api/v1/progress` 的 `reviewCards` 数量不变 → 再点并「确定重置」→ 弹出 `已重置`（`学习进度已清空，旅程重新开始。`）→ 点「知道了」关闭 → `/api/v1/progress` 的 `reviewCards` 与 `completedLessonIds` 清空；
  - 退出登录：点我的页「退出」→ 确认弹窗（标题 `退出登录`、文案 `退出后本地会话将被清除。`）→ 点弹窗「退出」→ 回到登录页（`欢迎回来`），`localStorage` 的 `viet.mobile.session` 被清除，旧 refreshToken 调 `/api/v1/auth/refresh` 返回 401（`token_reused` / `invalid_refresh_token`）。
- `npm test -w @viet/mobile` — 移动端纯函数与文案单测（`apps/mobile/src/features/practice-session.test.mjs`：一局 10 题五种题型齐全且不重复、选择题选项与正确下标、补声调必须带声调、听写/中译越接受不带声调、得分 = 答对数 / 总题数、答对 good / 答错 again；`practice-copy.test.mjs`：答题小抄文案与判分实现一致）。
- `npm run typecheck -w @viet/mobile` — 移动端 TypeScript 类型检查。
- `npm test -w @viet/mobile-contracts` — 复习卡评分与排序纯函数（`gradeReviewCard` / `orderReviewItems`）。
- `node scripts/smoke-runtime.mjs` — 移动端 API 段（注册、内容、进度、音频、refresh 轮换）覆盖 App 依赖的后端契约。
- `apps/mobile/app/(tabs)/learn.tsx` 节点坐标由 `apps/web/src/lib/mapPositions.test.mjs` 同源逻辑覆盖（纯函数）。
- 页面内尚未断言的细项：真实麦克风录音、音频真实发声（无头 Chrome 无语音设备，只断言播放按钮状态与音频 URL/字节）。
- `bash scripts/verify.sh` — 完整验证入口（包含以上全部）。

## 坑

- 移动端只调用 `apps/mobile-api`（端口 3001），不是 web 的 `apps/api`（8787）；起服务顺序必须先 api 再 mobile-api（api 负责建表与 seed）。
- 移动端练习计分口径：一局 10 题，得分 = 答对数 / 总题数；答对卡片按共享 Leitner 晋级（`good`），答错回到盒子 1（`again`，`dueAt = 现在 + 1 天`）并列入结算页的待复习队列；补声调题按 `exact` 判分（必须写出声调），听写与中译越按 `toneless` 判分。练习页用 `testID` 暴露题卡（`practice-question-<kind>:<itemId>`）与选项/输入/反馈/结算节点，供页面级断言定位。
- 两个后端共用同一个 SQLite 文件：`DATA_DIR/app.db`（默认回退到 `apps/api/data/app.db`）；不设 `DATA_DIR` 时两边落到同一文件。
- `apps/mobile-api` 生产环境必须设置 `JWT_SECRET`，开发默认 `mobile-dev-secret`。
- 移动端进度接口用 Bearer access token；token 过期要用 refresh token 换新，旧 refresh token 会被轮换失效。
- 移动端首页声调示例字段是 `example.vi` / `example.zh`，不是 `vi` / `zh`。
- 移动端页面 smoke 依赖 Expo web 导出：`expo export --platform web` 需要 `--clear` 才会读取新的 `EXPO_PUBLIC_API_URL`（Metro 缓存会沿用旧内联值）；导出产物写到临时目录，不进仓库。
- RN Web 把 `TextInput` 渲染成 `<input>`（可用 placeholder 选择），`Pressable` 渲染成可点击 `div`，tab 栏用 `role="tab"`；输入必须走原生 setter + `input` 事件，直接改 `value` React 不感知。
- RN Web 的 `Alert.alert` 是空实现（`class Alert { static alert() {} }`）：点「退出登录 / 重置全部学习进度」不会弹窗也不会执行 `onPress`。所以移动端不用 `Alert`，确认与提示弹窗统一走自绘的 `apps/mobile/src/components/ConfirmDialog.tsx`（RN `Modal` + `useConfirmDialog()`，卡片带 `testID="confirm-dialog"`，web 上渲染为 `[data-testid="confirm-dialog"]`），web 与原生行为一致；结构规则 `mobile-no-rn-alert` 禁止在 apps/mobile 引入 react-native 的 `Alert`。`scripts/smoke-mobile-web.mjs` 直接操作真实弹窗（按 `[data-testid="confirm-dialog"]` 找按钮），不再需要 DOM 垫片。
- 移动端 web 上音频由 `expo-audio` 的 `AudioPlayerWeb` 用 `new Audio(url)` 播放，不会产生 DOM `<audio>` 元素；页面级只能断言播放按钮（`aria-label`）与点击后的播放态（背景色 `rgb(201, 79, 31)`）。`accessibilityState.selected` 在 RN Web 0.21 不会映射成 `aria-selected`，不要用它做断言。
