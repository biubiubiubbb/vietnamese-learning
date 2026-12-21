# 移动端 API

## 这个功能是什么

`apps/mobile-api`（端口 3001）：移动端专用后端，负责移动端账号（Bearer + refresh token）、内容、进度、复习卡与音频接口，与 `apps/api` 共用同一个 SQLite 文件。

## 子功能

- 认证：`POST /api/v1/auth/register`、`login`、`refresh`、`logout`、`GET /api/v1/auth/me`（access/refresh token，refresh 轮换，禁用账号拒绝 refresh）。
- 内容：`GET /api/v1/content`、`GET /api/v1/content/units/:unitId`、`GET /api/v1/content/lessons/:id`（句子分块结构化）、`GET /api/v1/vocabulary`。
- 进度：`GET /api/v1/progress`、`POST /api/v1/progress/lessons/:id/complete`、`PUT /api/v1/progress/lessons/:id/score`、`POST /api/v1/progress/cards/:kind/:itemId/grade`、`DELETE /api/v1/progress`。
- 音频：`GET /api/v1/audio/index`、`GET /api/v1/audio/:id`（需认证）。
- 安全：按 IP 限流、CORS 白名单、生产 `JWT_SECRET` 校验、行解析走 `apps/mobile-api/src/rows.ts`。
- 契约：DTO 来自 `@viet/mobile-contracts/types`，Leitner 间隔来自 `@viet/shared/leitner`。

## 用户路径

1. 启动 api（8787）与 mobile-api（3001），两者指向同一 `DATA_DIR/app.db`（共用同一个 SQLite 文件，必须串行启动：先起 api 并等它 HTTP 就绪，再起 mobile-api；并发启动会争同一个文件的写锁，`busy_timeout` 让它排队等待而不是立刻 `database is locked`）。
2. 客户端 `POST /api/v1/auth/register` 拿到 `accessToken` / `refreshToken`。
3. 带 `Authorization: Bearer <accessToken>` 调 `/api/v1/content` 与 `/api/v1/progress`。
4. 提交课次完成/得分/复习卡评分，再读 `/api/v1/progress` 核对。
5. access token 过期时 `POST /api/v1/auth/refresh` 轮换，旧 refresh token 再使用应返回 401 `token_reused`。

## 验证入口

- 自动验证：有。
- `node scripts/smoke-runtime.mjs` — 断言：
  - 「POST /api/v1/auth/register 返回会话」
  - 「GET /api/v1/content 与 /api/content 同源且字段符合移动端契约」
  - 「GET /api/v1/content/lessons/:id 句子分块为结构化对象」
  - 「移动端进度写入与读取」
  - 「移动端音频索引指向可播放的真实音频字节」
  - 「refresh token 轮换并拦截复用」
  - 「未携带 token 时受保护接口返回 401」
- `npm test -w @viet/mobile-api` — `test/security.test.mjs`（限流、禁用账号、CORS、生产 JWT_SECRET）与 `test/rows.test.mjs`（行解析、非法行 500）。
- `node scripts/check-db.mjs` — 只读校验 `mobile_*` 表与共享表行字段。
- `node scripts/check-structure.mjs` — 校验 mobile-api 从 `@viet/mobile-contracts/types` 导入 DTO、不重抄契约。

## 坑

- 必须先启动 api 再启动 mobile-api：api 负责建表与 seed，mobile-api 只做增量 `mobile_*` 建表。
- mobile-api 的 `build` 用 tsup 打包 `@viet/shared`（shared 的 exports 指向 `.ts` 源），直接 `node dist/index.js` 才能启动；`tsx src/index.ts` 仅用于开发。
- 生产环境缺 `JWT_SECRET` 会启动退出；开发环境回退 `mobile-dev-secret` 并打告警。
- 默认 CORS 只放行本机来源 `http://localhost:5173`、`5174`、`8081` 及对应 127.0.0.1；其他来源需配置 `CORS_ORIGINS`。
- 行解析遇到非法枚举/字段会抛错返回 500，不用回退值继续；`node scripts/check-db.mjs` 可提前发现脏行。
