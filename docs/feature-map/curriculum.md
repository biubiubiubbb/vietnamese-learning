# 单元与课程浏览

## 这个功能是什么

学习端的「课程地图」：按单元（Unit）→ 课次（Lesson）两级浏览静态课程内容，并从课次页进入练习。

## 子功能

- 课程地图页 `/learn`：列出全部单元与每个单元的课次进度。
- 单元页 `/unit/:unitId`：展示本单元课程列表、上/下一单元跳转、下一节待学课次。
- 课次页 `/lesson/:lessonId`：展示本课词汇、语法、对话，并提供「进入练习」按钮。
- 首页 `/`：访客第一课入口，登录用户继续学习、复习与练习 dock，当前单元进度和六调琴键；不虚构访客进度。
- 移动端学习地图 `apps/mobile/app/(tabs)/learn.tsx`：以「站点 + 节点」形式展示单元与课次完成度。

## 用户路径

1. 打开 `http://localhost:5173/`，访客可进第一课；登录用户继续上次课次或处理复习。
2. 点「查看完整课程地图 →」或导航到 `/learn`，看到单元列表。
3. 点某个单元进入 `/unit/:unitId`，看到该单元的课次列表与完成状态。
4. 点某节课进入 `/lesson/:lessonId`，看到词汇 / 语法 / 对话三段内容。
5. 点「开始练习」进入 `/lesson/:lessonId/practice`（需登录）。

## 验证入口

- 自动验证：有。
- `node scripts/smoke-runtime.mjs` — 断言「GET /api/content 返回完整且引用自洽的内容」：每个课次的 `unitId` 与所属单元一致、课次不重复、课次引用的词条都存在、句子都能找到所属课次。
- `node scripts/smoke-web.mjs` — 断言「web 首页真实渲染（live API 内容）」：首页真实渲染出 API 返回的单元标题与课次标题，且没有卡在「正在加载学习内容」。
- `node --test apps/web/src/lib/mapPositions.test.mjs` — 移动端学习地图节点坐标计算。
- `bash scripts/verify.sh` — 完整验证（typecheck → 单测 → build → 结构检查 → runtime/web smoke）。

## 坑

- 内容启动时由 `hydrateContent()` 从 `GET /api/content` 写入，Web 练习链路另行实时取数；接口失败时保留明确错误/静态兜底状态。
- `/lesson/:lessonId/practice` 需要登录态，未登录会被 `RequireAuth` 弹回登录页，不是 404。
- 课程顺序依赖 `sort_order`，后台改顺序后「上一课/下一课」会跟着变。
- 单元完成度是按课次完成标记算的百分比，改数据库里的 `deleted_at` 会让课次从地图上消失。
