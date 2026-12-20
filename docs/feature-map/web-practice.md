# Web 练习

## 这个功能是什么

Web 练习中心 `/practice`：五种题型（听词选义、听句选义、听写句子、无调输入、看中文写越南语）以及课次内的随堂练习。

## 子功能

- 练习中心 `/practice`：选择题型、展示题量与高频词预览。
- 题型模式：`listen-word`、`listen-sentence`、`dictation`、`untoned`、`translate`（见 `apps/web/src/pages/PracticePage.tsx`）。
- 判分：`apps/web/src/lib/quiz.ts` — `normalizeAnswer`、`stripTones`、`checkAnswer`（忽略大小写与声调差异）。
- 课次练习 `/lesson/:lessonId/practice`：课文练习 + 句子练习，完成后记录课次完成。
- 作答结果写入 api：`POST /api/account/progress/lesson` 与 `POST /api/account/progress/score`。

## 用户路径

1. 登录后从首页「听写练习」卡片或 `/practice` 进入练习页。
2. 选择题型（如「听写句子」），点开始。
3. 播放音频，选择题点选项、填空题输入越南语后提交。
4. 看到对错反馈与正确答案，完成全部题目后出现重新开始。

## 验证入口

- 自动验证：无（五种题型的页面交互与判分流程没有自动测试；`apps/web/src/lib/quiz.ts` 也还没有单测）。
- 现有相关：
  - `node scripts/smoke-runtime.mjs` — 断言「客户账号注册 / 登录态 / 进度写入与读取」：覆盖练习结果写入的 `progress/lesson`、`progress/score` 与读回。
  - `node scripts/smoke-web.mjs` — 首页真实渲染断言（首页「今日任务」里的听写练习入口）。
  - `npm test -w @viet/web` — 目前只覆盖 `homeView` 与 `mapPositions` 纯函数。
- 缺少：`apps/web/src/lib/quiz.ts` 的判分单测（尤其 `stripTones` / `checkAnswer` 边界），以及 `/practice` 各题型的 DOM 渲染或端到端断言。

## 坑

- 判分允许不带声调（「xin chao」判对），这是有意行为，不是 bug；改判分规则要同步 `apps/web/src/lib/quiz.ts` 与测试。
- 练习页需要登录（`RequireAuth`），未登录直接访问 `/practice` 会跳登录页。
- 进度写入需要带会话 Cookie；curls 不带 Cookie 会得到 401。
- 课次练习与练习中心是两套入口但共用进度存储，练习中心不记课次完成。
