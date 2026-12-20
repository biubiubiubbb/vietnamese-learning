# 复习与 Leitner 进度

## 这个功能是什么

五盒 Leitner 间隔复习：按「again / good」评分推进或降级卡片盒子，计算下次到期时间，网页与移动端共用同一份间隔算法。

## 子功能

- 间隔算法：`packages/shared/src/leitner.ts` — `LEITNER_INTERVAL_DAYS = [1,2,4,7,15]`、`nextLeitnerBox`（good 晋级封顶 5，again 降回 1）、`leitnerIntervalDays`、`leitnerDueAt`。
- Mobile contracts 适配：`packages/mobile-contracts/src/leitner.ts` 的 `gradeReviewCard` / `orderReviewItems`（到期在前、新题在后）。
- Web 复习页 `/review`：展示到期卡与新卡，评分后写入本地进度。
- Web 学习进度页 `/progress`：统计已完成课次、正确率与到期卡数量。
- API 进度：api `POST /api/account/progress/card` 写 `user_cards`；mobile-api `POST /api/v1/progress/cards/:kind/:itemId/grade` 写 `mobile_cards`。

## 用户路径

1. 登录后在首页点「今日复习」或导航进入 `/review`。
2. 看到卡片正面（越南语 / 句子），回想中文后翻面，点「again」或「good」。
3. 页面按到期时间与未学新题排序展示下一张卡。
4. 在 `/progress` 查看完成课次、正确率、到期卡片统计。

## 验证入口

- 自动验证：有（算法与接口有自动验证；Web 复习页翻卡交互无 UI 断言，见「坑」）。
- `node scripts/smoke-runtime.mjs` — 断言「客户账号注册 / 登录态 / 进度写入与读取」：`POST /api/account/progress/card` 后 `box === 1` 且 `GET /api/account/progress` 读回一致。
- `node scripts/smoke-runtime.mjs` — 断言「移动端进度写入与读取」：`POST /api/v1/progress/cards/vocab/:id/grade` 返回 `box === 1`，并在 `GET /api/v1/progress` 的 `reviewCards` 中出现。
- `npm test -w @viet/shared` — `src/leitner.test.ts`：盒子 1→2→3→4→5→5 晋级、封顶、1/2/4/7/15 间隔、again 降级回 1。
- `npm test -w @viet/mobile-contracts` — `src/leitner.test.ts`：`gradeReviewCard` 盒晋级与 again 降级、`orderReviewItems` 到期在前新题在后。
- `node scripts/check-db.mjs` — 只读校验 `user_cards` / `mobile_cards` 的 `box` 与 `kind` 枚举。

## 坑

- 两张进度表不互通：web 用 `user_cards`，mobile-api 用 `mobile_cards`（账号表也是两套），不要用 web 账号的进度去断言移动端接口。
- 盒子编号只有 1–5，`again` 永远回到 1，`good` 在 5 封顶；间隔单位是天，不是小时。
- 间隔算法只允许存在于 `packages/shared/src/leitner.ts`，其他包自建常量表会被 `node scripts/check-structure.mjs` 报红。
- Web 复习页的点击翻卡与排序展示目前没有自动 UI 断言。
