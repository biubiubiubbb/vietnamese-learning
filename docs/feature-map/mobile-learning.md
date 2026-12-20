# 移动端学习流程

## 这个功能是什么

Expo 客户端的学习主流程：登录/注册 → 首页继续学习与今日待复习 → 学习地图 → 课次学习 → 练习入口 → 复习卡评分 → 我的页进度与播放偏好。

## 子功能

- 登录 / 注册：`apps/mobile/app/(auth)/login.tsx`、`register.tsx`。
- 首页 `apps/mobile/app/(tabs)/index.tsx`：问候、继续学习卡片（当前单元/课次/目标）、今日待复习。
- 学习地图 `apps/mobile/app/(tabs)/learn.tsx`：单元进度与课次节点。
- 课次页 `apps/mobile/app/lesson/[lessonId].tsx`：本课目标、听对话（分角色朗读）、语法贴士。
- 练习 `apps/mobile/app/(tabs)/practice.tsx`：练习类型入口与高频词预览。
- 复习 `apps/mobile/app/(tabs)/review.tsx`：词汇/句子卡片翻面与 again/good 评分（乐观更新走 `gradeReviewCard` + `orderReviewItems`）。
- 我的 `apps/mobile/app/(tabs)/profile.tsx`：完成课次、待复习、正确率、按单元进度、播放偏好、退出登录。
- 数据层 `apps/mobile/src/features/learning.tsx`、`session.tsx`、`audio.tsx`，接口客户端 `apps/mobile/src/api/client.ts`。

## 用户路径

1. 打开 App → 无会话进 `/(auth)/login`，登录或注册后进 `/(tabs)` 首页。
2. 首页点「继续 →」进入 `/lesson/[lessonId]`，看对话与语法。
3. 切到「学习」tab 看学习地图，点课次进入学习。
4. 切到「复习」tab 选词汇或句子，翻卡后点 again / good。
5. 切到「我的」tab 查看统计与播放偏好，点「退出」回登录页。

## 验证入口

- 自动验证：无（Expo 界面没有自动化渲染/交互测试，无法在无模拟器环境断言页面；后端接口与纯函数另有覆盖）。
- 现有相关：
  - `npm run typecheck -w @viet/mobile` — 移动端 TypeScript 类型检查。
  - `npm test -w @viet/mobile-contracts` — 复习卡评分与排序纯函数（`gradeReviewCard` / `orderReviewItems`）。
  - `node scripts/smoke-runtime.mjs` — 移动端 API 段（注册、内容、进度、音频、refresh 轮换）覆盖 App 依赖的后端契约。
  - `apps/mobile/app/(tabs)/learn.tsx` 节点坐标由 `apps/web/src/lib/mapPositions.test.mjs` 同源逻辑覆盖（纯函数）。
- 缺少：移动端页面级自动化测试（Expo 渲染或 E2E）；当前需人工用模拟器按上述用户路径检查。

## 坑

- 移动端只调用 `apps/mobile-api`（端口 3001），不是 web 的 `apps/api`（8787）；起服务顺序必须先 api 再 mobile-api（api 负责建表与 seed）。
- 两个后端共用同一个 SQLite 文件：`DATA_DIR/app.db`（默认回退到 `apps/api/data/app.db`）；不设 `DATA_DIR` 时两边落到同一文件。
- `apps/mobile-api` 生产环境必须设置 `JWT_SECRET`，开发默认 `mobile-dev-secret`。
- 移动端进度接口用 Bearer access token；token 过期要用 refresh token 换新，旧 refresh token 会被轮换失效。
- 移动端首页声调示例字段是 `example.vi` / `example.zh`，不是 `vi` / `zh`。
