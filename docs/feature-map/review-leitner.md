# 复习与 Leitner 进度

## 这个功能是什么

五盒 Leitner 间隔复习：按「again / good」评分推进或降级卡片盒子，计算下次到期时间，网页与移动端共用同一份间隔算法。

## 子功能

- 间隔算法：`packages/shared/src/leitner.ts` — `LEITNER_INTERVAL_DAYS = [1,2,4,7,15]`、`nextLeitnerBox`（good 晋级封顶 5，again 降回 1）、`leitnerIntervalDays`、`leitnerDueAt`。
- Mobile contracts 适配：`packages/mobile-contracts/src/leitner.ts` 的 `gradeReviewCard` / `orderReviewItems`（到期在前、新题在后）。
- Web 复习页 `/review`：冻结本轮到期/新卡，点词听音、卡片翻面、可独立查看释义；「忘了 / 记住了」写入进度，句子另走独立复习流程。
- Web 学习进度页 `/progress`：统计已完成课次、正确率与到期卡数量。
- API 进度：api `POST /api/account/progress/card` 与 mobile-api `POST /api/v1/progress/cards/:kind/:itemId/grade` 写同一张 `user_cards`（两端账号已合并）。

## 用户路径

1. 登录后在首页点复习入口，或手机「更多」→「复习」进入 `/review`。
2. 看到越南语正面，点词听音、点卡片翻面；释义可单独查看，点「忘了」或「记住了」评分。
3. 页面按到期时间与未学新题排序展示下一张卡。
4. 在 `/progress` 查看完成课次、正确率、到期卡片统计。

## 验证入口

- 自动验证：有。
- `node scripts/smoke-runtime.mjs` — 断言「客户账号注册 / 登录态 / 进度写入与读取」：`POST /api/account/progress/card` 后 `box === 1` 且 `GET /api/account/progress` 读回一致。
- `node scripts/smoke-runtime.mjs` — 断言「移动端进度写入与读取」：`POST /api/v1/progress/cards/vocab/:id/grade` 返回 `box === 1`，并在 `GET /api/v1/progress` 的 `reviewCards` 中出现。
- `npm test -w @viet/shared` — `src/leitner.test.ts`：盒子 1→2→3→4→5→5 晋级、封顶、1/2/4/7/15 间隔、again 降级回 1。
- `npm test -w @viet/mobile-contracts` — `src/leitner.test.ts`：`gradeReviewCard` 盒晋级与 again 降级、`orderReviewItems` 到期在前新题在后。
- `node scripts/smoke-pages.mjs responsive` — 真实 Chrome 复习翻卡，「记住了」与「忘了」分别发出 `good` / `again` 请求；等两次写库响应后读回 `user_cards`。新卡第一次 `good` 由 `nextLeitnerBox(undefined, 'good')` 得 box1，之后才 1→2，不能误断言首次为 box2。
- `node scripts/check-db.mjs` — 只读校验 `user_cards` 的 `box` 与 `kind` 枚举。

## 坑

- 进度表只有一张 `user_cards`（账号表也是一张 `users`），Web 与移动端读写的是同一份进度；旧表 `mobile_cards` 等已废弃，代码里再出现会被结构检查报红。
- 盒子编号只有 1–5，`again` 永远回到 1，`good` 在 5 封顶；间隔单位是天，不是小时。
- 间隔算法只允许存在于 `packages/shared/src/leitner.ts`，其他包自建常量表会被 `node scripts/check-structure.mjs` 报红。
- 复习评分在服务端响应后才更新前端，UI 测试必须等请求完成，不能只看卡片已切换。
