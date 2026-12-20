# Web 练习

## 这个功能是什么

Web 练习中心 `/practice`：五种题型（听词选义、听句选中文、听写句子、补全声调、中译越）以及课次内的随堂练习。

## 子功能

- 练习中心 `/practice`：选择题型、展示题量、答题过程与结束页得分。
- 题型模式：`listen-word`、`listen-sentence`、`dictation`、`untoned`、`translate`（见 `apps/web/src/pages/PracticePage.tsx`）。
- 判分：`apps/web/src/lib/quiz.ts` — `normalizeAnswer`（大小写 / 首尾空白 / 首尾标点 / 连续空白归一）、`stripTones`（去声调、đ 的横杠与附加符号）、`checkFill` / `checkAnswer`。
- 课次练习 `/lesson/:lessonId/practice`：课文练习 + 句子练习，完成后记录课次完成。
- 作答结果写入 api：`POST /api/account/progress/lesson` 与 `POST /api/account/progress/score`。

## 用户路径

1. 登录后从首页「听写练习」卡片或 `/practice` 进入练习页。
2. 选择题型（如「听写句子」），点开始。
3. 播放音频，选择题点选项、填空题输入越南语后提交。
4. 看到对错反馈与正确答案，走完全部题目后出现「本组得分 X / N」与「去复习 →」。

## 验证入口

- 自动验证：有。
- `npm test -w @viet/web` — `apps/web/src/lib/quiz.test.mjs` 覆盖 `stripTones` 的声调/附加符号/đ 处理、`normalizeAnswer` 的大小写与空白/标点归一、`checkFill` 的 accept 备选、`checkAnswer` 在 `exact` 与 `toneless` 两种模式下的对错判定（多音节、全拼无声调、部分正确、多词、首尾标点）。
- `node scripts/smoke-pages.mjs practice` — 无头 Chrome 逐个题型走一遍：`listen-word`、`listen-sentence`、`dictation`、`untoned`、`translate` 都答题并提交，断言对错反馈文案（`✓ 答对了` / `✗ 再听一遍试试` / `✗ 字母对了，声调还没写对`）、答错时展示 `正确答案：`、结束页 `本组得分 X / N` 与答对次数一致、`去复习` 入口存在。
- `node scripts/smoke-runtime.mjs` — 断言「客户账号注册 / 登录态 / 进度写入与读取」：覆盖练习结果写入的 `progress/lesson`、`progress/score` 与读回。
- `node scripts/smoke-web.mjs` — 首页真实渲染断言（首页「今日任务」里的听写练习入口）。
- `bash scripts/verify.sh` — 完整验证入口（包含以上全部）。

## 坑

- 判分按 `normalizeAnswer` 归一后**严格比对**（保留声调）：`checkAnswer` 的 `toneless` 参数目前不改变判定，只用于提示「✗ 字母对了，声调还没写对」。输入 `xin chao` 对 `xin chào` 判错，这是现状；改判分规则要同步 `apps/web/src/lib/quiz.test.mjs` 与 `docs/feature-map/mobile-learning.md` 里移动端「可带可不带声调」的文案差异。
- `stripTones` 不去标点（`Xin chào!` → `xin chao!`），只去声调与附加符号；`normalizeAnswer` 只去首尾标点，内部标点保留。
- 练习页需要登录（`RequireAuth`），未登录直接访问 `/practice` 会跳登录页；`smoke-pages.mjs` 先注册账号并通过 CDP 注入 `user_session` Cookie。
- 题目从词库/句库随机抽样：自动化断言不依赖具体题目，而是按当前题目实时读答案（中译越按中文释义反查越南语）或断言反馈的合法集合。
- 无头 Chrome 没有语音设备，播放按钮存在但不发声；断言只看反馈与得分，不断言音频。
- 练习中心不写课次完成，只写练习成绩；课次完成在 `/lesson/:lessonId/practice` 的「完成本课，盖章打卡」里写。
