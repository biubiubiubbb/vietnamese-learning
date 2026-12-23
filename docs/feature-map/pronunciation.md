# 发音与字母

## 这个功能是什么

发音中心：六个声调、29 个越南语字母、易混音对立项与标调规则。首页提供可直接试听的六调琴键；知识提示按需展开。

## 子功能

- 发音页 `/pronunciation`：六调琴键（名称、曲线、例词）、可展开的记忆钩子、首屏 12 个字母与全部字母展开、跟读录音、最小对立与标调规则弹层。
- 首页六调琴键：使用接口 `tone.example.vi` 的例词，点击播放/停止，曲线反馈当前声调。
- 发音按钮：`SpeakButton` 朗读越南语例词 / 字母 / 最小对立体。
- 移动端内容接口：`pronunciation.tones`（含 `example.vi` / `example.zh`）与 `pronunciation.minimalPairs`（含 `pair` 数组）。

## 用户路径

1. 首页点六个声调例词直接试听，或导航进入 `/pronunciation`。
2. 在「六个声调」区域点琴键对比曲线，展开星星图标查看记忆钩子。
3. 在「29 个字母」区域浏览首屏 12 个字母，点「全部字母」展开 29 张。
4. 在「跟读录音」区域试听原音、录音回放。
5. 在「易混音」点任一组打开弹层逐词试听；点标调规则打开对应例词与说明。

## 验证入口

- 自动验证：有。
- `node scripts/smoke-pages.mjs pronunciation` — 无头 Chrome 断言：
  - `/pronunciation` 渲染「六个声调」区块 6 条 `.tone-detail`，包含 `name`、`example.vi`、`example.zh`；展开 `.tone-note summary` 后检查 `zhFeel`；
  - 「29 个字母」首屏 12 张，点「全部字母」后渲染 29 张 `.word-card`；
  - 「易混音」区块 `.minimal-pair-grid > button` 数量等于接口 `pronunciation.minimalPairs.length`（每组可含 2 或 3 个词）；
  - 「标调规则」区块包含「声调符号标在哪个元音上」与「qu 和 gi 视为一个辅音」；
  - 首页 `.tone-key` 展示六个声调的 `tone.example.vi`（`ba / bá / bà / bả / bã / bạ`），且不出现 `undefined` / 占位兜底文案（回归断言）。
- `node scripts/smoke-pages.mjs responsive` — 390px 发音页无横向溢出，手机导航与翻译浮球不重叠。
- `node scripts/smoke-runtime.mjs` — 断言「GET /api/content 返回完整且引用自洽的内容」要求 `pronunciation.tones.length === 6`；断言「GET /api/v1/content 与 /api/content 同源且字段符合移动端契约」校验每个声调的 `example.vi` / `example.zh` 非空、最小对立项含 `pair` 数组。
- `node scripts/smoke-web.mjs` — 首页渲染时校验发音区块（发音与字母）出现。
- `bash scripts/verify.sh` — 完整验证入口。

## 坑

- 发音数据在 `packages/shared/src/pronunciation.ts`，改数据后要重新 `npm run build` 才进产物。
- 浏览器朗读依赖系统语音；无越南语语音时静音，不报错；无头 Chrome 没有语音设备，断言只看 DOM 渲染。
- 「六个声调」数量与「29 个字母」数量在断言里写死，新增/删除要同步 `scripts/smoke-pages.mjs` 与 `scripts/smoke-runtime.mjs`。
- 声调示例字段是 `example.vi` / `example.zh`（不是 `vi` / `zh`）；首页发音热身必须渲染 `tone.example.vi`，早期移动端首页曾因字段名写错显示兜底文案，`smoke-pages.mjs pronunciation` 的首页断言是它的回归保护。
- 跟读录音组件在本页而不在课次练习页；无麦克风权限时的降级提示在 `node scripts/smoke-pages.mjs lesson-practice` 的「影子跟读」断言里覆盖。
