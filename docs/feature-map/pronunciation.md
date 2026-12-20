# 发音与字母

## 这个功能是什么

发音中心：六个声调、29 个越南语字母、易混音对立项（minimal pairs）与标调规则，并配示例发音。

## 子功能

- 发音页 `/pronunciation`：六个声调卡片（名称、例词、例义）、29 个字母表、易混音对比、标调规则。
- 示例发音：`SpeakButton` 朗读越南语例词 / 字母。
- 移动端内容接口：`pronunciation.tones`（含 `example.vi` / `example.zh`）与 `pronunciation.minimalPairs`（含 `pair` 数组）。

## 用户路径

1. 从首页「去发音页 →」或导航进入 `/pronunciation`。
2. 在「六个声调」区域点播放按钮听例词。
3. 在「29 个字母」区域浏览字母与读音。
4. 在「易混音」区域对比成对音素，底部查看「标调规则」。

## 验证入口

- 自动验证：无（发音页 UI 没有渲染断言；接口数据有断言）。
- 现有相关：
  - `node scripts/smoke-runtime.mjs` — 断言「GET /api/content 返回完整且引用自洽的内容」要求 `pronunciation.tones.length === 6`。
  - `node scripts/smoke-runtime.mjs` — 断言「GET /api/v1/content 与 /api/content 同源且字段符合移动端契约」校验每个声调的 `example.vi` / `example.zh` 非空、最小对立项含 `pair` 数组。
  - `node scripts/smoke-web.mjs` — 首页渲染时校验发音区块（发音与字母）出现。
- 缺少：`/pronunciation` 页面的 DOM 渲染断言（六个声调、29 个字母、易混音是否展示）与朗读行为。

## 坑

- 发音数据在 `packages/shared/src/pronunciation.ts`，改数据后要重新 `npm run build` 才进产物。
- 浏览器朗读依赖系统语音；无越南语语音时静音，不报错。
- 「六个声调」数量写死为 6，新增/删除声调要同步改 `smoke-runtime.mjs` 的断言。
- 声调示例字段是 `example.vi` / `example.zh`（不是 `vi` / `zh`），早期移动端首页曾因此渲染空值。
