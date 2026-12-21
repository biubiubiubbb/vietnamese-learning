# 发音与字母

## 这个功能是什么

发音中心：六个声调、29 个越南语字母、易混音对立项（minimal pairs）与标调规则，并配示例发音；首页有「1 分钟发音热身」。

## 子功能

- 发音页 `/pronunciation`：六个声调卡片（名称、调号、走势图、例词、例义、记忆钩子）、29 个字母表、跟读录音、易混音对比与最小对立体、标调规则。
- 首页「1 分钟发音热身」：展示六个声调的 `tone.example.vi` 例词芯片与「去发音页 →」入口。
- 发音按钮：`SpeakButton` 朗读越南语例词 / 字母 / 最小对立体。
- 移动端内容接口：`pronunciation.tones`（含 `example.vi` / `example.zh`）与 `pronunciation.minimalPairs`（含 `pair` 数组）。

## 用户路径

1. 首页底部看到「1 分钟发音热身」的六个声调例词，点「去发音页 →」或导航进入 `/pronunciation`。
2. 在「六个声调」区域看名称/走势/例词并点播放。
3. 在「29 个字母」区域浏览 29 张字母卡片（名称、IPA、近似音、备注）。
4. 在「跟读录音」区域试听原音、录音回放。
5. 在「易混音」区域对比声母/韵母分组与最小对立体，底部查看「标调规则」。

## 验证入口

- 自动验证：有。
- `node scripts/smoke-pages.mjs pronunciation` — 无头 Chrome 断言：
  - `/pronunciation` 渲染「六个声调」区块恰好 6 行，且包含每个声调的 `name`、`example.vi`、`example.zh` 与「记忆钩子」；
  - 「29 个字母」区块渲染 29 张 `.word-card` 字母卡片；
  - 「易混音」区块包含「最小对立体」，数量等于接口 `pronunciation.minimalPairs.length`；
  - 「标调规则」区块包含「声调符号标在哪个元音上」与「qu 和 gi 视为一个辅音」；
  - 首页「1 分钟发音热身」卡片展示六个声调的 `tone.example.vi`（`ba / bá / bà / bả / bã / bạ`），且不出现 `undefined` / 占位兜底文案（回归断言）。
- `node scripts/smoke-runtime.mjs` — 断言「GET /api/content 返回完整且引用自洽的内容」要求 `pronunciation.tones.length === 6`；断言「GET /api/v1/content 与 /api/content 同源且字段符合移动端契约」校验每个声调的 `example.vi` / `example.zh` 非空、最小对立项含 `pair` 数组。
- `node scripts/smoke-web.mjs` — 首页渲染时校验发音区块（发音与字母）出现。
- `bash scripts/verify.sh` — 完整验证入口。

## 坑

- 发音数据在 `packages/shared/src/pronunciation.ts`，改数据后要重新 `npm run build` 才进产物。
- 浏览器朗读依赖系统语音；无越南语语音时静音，不报错；无头 Chrome 没有语音设备，断言只看 DOM 渲染。
- 「六个声调」数量与「29 个字母」数量在断言里写死，新增/删除要同步 `scripts/smoke-pages.mjs` 与 `scripts/smoke-runtime.mjs`。
- 声调示例字段是 `example.vi` / `example.zh`（不是 `vi` / `zh`）；首页发音热身必须渲染 `tone.example.vi`，早期移动端首页曾因字段名写错显示兜底文案，`smoke-pages.mjs pronunciation` 的首页断言是它的回归保护。
- 跟读录音组件在本页而不在课次练习页；无麦克风权限时的降级提示在 `node scripts/smoke-pages.mjs lesson-practice` 的「影子跟读」断言里覆盖。
