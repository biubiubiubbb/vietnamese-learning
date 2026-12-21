# 句子练习

## 这个功能是什么

围绕课程句子做听辨、拼写与词序练习：课次内「句子练习 + 课文练习」一次完成，并支持影子跟读录音。

## 子功能

- 课次练习页 `/lesson/:lessonId/practice`：句子练习（挖空 / 词序 / 中译越）与课文练习（选择 / 填空）两段，答完展示「得分 X / N」与「完成本课，盖章打卡」。
- 内容数据源（实时）：课次练习页经 `apps/web/src/lib/useLiveContent.ts` 每次进入实时请求 `GET /api/content`，取课次、所属单元、下一课与句子/课文练习；`apps/web/src/components/SentencePractice.tsx` 改为由页面传入 `sentences`，不再读静态内容。加载中显示「正在加载练习题…」，接口失败显示「练习题加载失败」+ 错误文案 + 「重试」，不回退静态常量。
- 句子区 `apps/web/src/components/SentenceSection.tsx`：展示句子并可展开分块（role / vi / zh）。
- 影子跟读 `apps/web/src/components/ShadowingRecorder.tsx`：位于发音页 `/pronunciation`，可听原音、录音回放；无麦克风或权限被拒时给出降级提示。
- 朗读按钮 `apps/web/src/components/SpeakButton.tsx`：朗读句子。
- 翻译小挂件 `apps/web/src/components/TranslateWidget.tsx`：查看句子译文。

## 用户路径

1. 从 `/lesson/:lessonId` 点「开始练习」进入练习页（需登录）。
2. 句子练习与课文练习题目一次全部渲染：输入答案或点选词块/选项后点「提交」。
3. 每题提交后立刻看到「✓ 答对了」或「✗ 再想想 / 正确答案」反馈。
4. 课文练习全部作答后出现「得分 X / N」与「完成本课，盖章打卡」，点完成写入进度并显示「已完成 ✓」。
5. 到 `/pronunciation` 的「跟读录音」区块试听原音、点「● 开始录音」；麦克风不可用时显示降级提示。

## 验证入口

- 自动验证：有。
- `node scripts/smoke-pages.mjs lesson-practice` — 无头 Chrome 对首课 `/lesson/:lessonId/practice` 断言：
  - 页面标题「练习 · 课次标题」、题目总数「本课共 N 题」渲染；
  - 逐题作答（填空输入乱填、词序题依次点选词块、选择题点选项）后每张卡片都出现对错反馈（`✓ 答对了` / `✗ 再想想` / `✗ 正确答案：`），填空题判错时展示 `正确答案：` 或 `参考答案：`，且乱填至少出现一次判错反馈；
  - 全部答完出现 `得分 X / N` 与「完成本课，盖章打卡」按钮；点击后出现 `已完成 ✓` 且 `/api/account/progress` 的 `completedLessons` 包含该课次；
  - 影子跟读：访问 `/pronunciation` 点「开始录音」，断言出现麦克风权限/设备降级提示（`麦克风权限被拒绝` / `没有找到可用的麦克风` / `没能打开麦克风` / `当前浏览器不支持录音`）。
- `node scripts/smoke-pages.mjs live-content` — 断言后台改掉句子内容后从首页经 SPA 跳转进课次练习页（不刷新整页）就能看到并作答新句子；题库为空显示空态、接口不可用显示错误提示与重试。
- `node scripts/smoke-runtime.mjs` — 断言「GET /api/content 返回完整且引用自洽的内容」：每条句子都能找到所属课次；断言「客户账号注册 / 登录态 / 进度写入与读取」覆盖 `progress/lesson` 写入。
- `node scripts/smoke-web.mjs` — 首页真实渲染断言（今日任务中的练习入口）。
- `npm test -w @viet/api` — 含 `trash-restore.test.mjs`，覆盖句子写入接口的校验与恢复。
- `npm test -w @viet/shared` — `packages/shared/src/quiz.test.ts` 覆盖 `checkFill` / `checkAnswer` 判分边界（句子练习的挖空与中译越都用 `checkFill`）。
- `bash scripts/verify.sh` — 完整验证入口。

## 坑

- 判分口径：课次句子练习的挖空与中译越调用共享 `checkFill`（`normalizeAnswer` 归一后保留声调严格比对）；`/practice` 与移动端练习的听写/中译越用 `checkAnswer(..., 'toneless')` 接受不带声调输入（2026-12-21 主人拍板），补声调用 `exact`。判分逻辑唯一实现在 `packages/shared/src/quiz.ts`。
- 句子练习与课文练习都渲染在同一页，且每张练习卡都有独立「提交」按钮；自动化按卡片内是否仍有「提交」按钮判断哪些题还没作答。
- 「完成本课，盖章打卡」只在课文练习全部作答后出现（句子练习未答完不影响出现）；完成会写 `/api/account/progress/lesson`，需要登录 Cookie。
- 影子跟读组件不在课次练习页，而在 `/pronunciation`；无头 Chrome 未授权麦克风时会走 `NotAllowedError` / `NotFoundError` 降级分支，断言只看提示文案。
- 影子跟读的录音只留在页面内存，刷新即丢弃、不上传；「提示」按钮只展开词块/提示文案，不会自动填答案。
