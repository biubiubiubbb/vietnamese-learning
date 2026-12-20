# 句子练习

## 这个功能是什么

围绕课程句子做听辨与拼写练习：听句子选答案、听写句子、看中文写越南语，并支持影子跟读录音。

## 子功能

- 课次句子练习 `/lesson/:lessonId/practice`：课文练习（Exercise）与句子练习（Sentence）两段。
- 句子区 `apps/web/src/components/SentenceSection.tsx`：展示句子并可展开分块（role / vi / zh）。
- 影子跟读 `apps/web/src/components/ShadowingRecorder.tsx`：录音并回放，用于对比发音。
- 朗读按钮 `apps/web/src/components/SpeakButton.tsx`：朗读句子。
- 翻译小挂件 `apps/web/src/components/TranslateWidget.tsx`：查看句子译文。

## 用户路径

1. 从 `/lesson/:lessonId` 点「开始练习」进入练习页（需登录）。
2. 播放音频后作答：选择题点选项，填空题输入越南语。
3. 提交后立刻看到对错与正确答案。
4. 全部题目做完显示完成页，并可「返回学习」或「返回本单元」。

## 验证入口

- 自动验证：无（句子练习 UI 没有渲染或交互断言；内容数据与后台写入接口有自动检查）。
- 现有相关：
  - `node scripts/smoke-runtime.mjs` — 断言「GET /api/content 返回完整且引用自洽的内容」：每条句子都能找到所属课次，课次引用的词条都存在。
- `node scripts/smoke-runtime.mjs` — 断言「GET /api/v1/content/lessons/:id 句子分块为结构化对象」：句子 `chunks` 的 `vi` / `zh` / `role` 均为字符串。
- `npm test -w @viet/api` — 含 `trash-restore.test.mjs`，覆盖句子写入接口的校验与恢复。
- `bash scripts/verify.sh` — 完整验证入口。

## 坑

- 判分对声调宽容：`stripTones` 会去掉声调再比较，输入「xin chao」也算对，见 `apps/web/src/lib/quiz.ts`。
- 句子练习需要登录才能进入，未登录会跳登录页。
- 影子跟读需要麦克风权限；无权限时录音按钮不可用，其余流程不受影响。
- 句子练习页目前**没有自动 UI 验证**（只有内容与接口层断言），见 `docs/feature-map/README.md` 待办清单。
