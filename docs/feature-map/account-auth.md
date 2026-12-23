# 账号登录与注册

## 这个功能是什么

一套账号体系的登录、注册、登出与限流：Web 与移动端共用同一张 `users` 表和同一份学习进度，差别只在会话载体（Web 用 Cookie 会话、移动端用 access/refresh token）；另有管理员账号。

## 子功能

- Web 客户账号：`/login`、`/register` 使用独立中越入场页（`apps/web/src/components/AccountForm.tsx`、`apps/web/src/styles/auth.css`），手机无站点底栏、16px 输入字号、密码显隐；接口 `POST /api/account/register`、`POST /api/account/login`、`POST /api/account/logout`、`GET /api/account/me`（Cookie `user_session`）。
- 管理员账号：`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/me`（Cookie `admin_session`）。
- 移动端会话：`apps/mobile/app/(auth)/login.tsx`、`register.tsx`；接口 `POST /api/v1/auth/register`、`login`、`refresh`、`logout`、`GET /api/v1/auth/me`；与 Web 用同一张 `users` 表（`user_sessions` 存 Web 会话，`user_refresh_tokens` 存移动端 refresh token）。
- 账号与进度合并：账号表 `users`，进度表 `user_lesson_completions`、`user_scores`、`user_cards`；旧的 `mobile_users` / `mobile_*` 表已废弃，升级旧库用 `node scripts/migrate-accounts.mjs`。
- 安全策略：登录失败 5 次锁定 15 分钟；注册/登录/刷新按 IP 每小时限流（`MOBILE_REGISTER_LIMIT_PER_HOUR` 等）；refresh token 轮换并拦截复用；禁用账号 refresh 返回 401。
- 密码哈希：新格式 `scrypt$v1$...`，兼容旧 `salt:hash` 与 `scrypt$salt$hash`（`@viet/shared/server/password`）。

## 用户路径

1. Web：首页点「登录 / 注册」进入 `/login` 或 `/register`，提交后拿到会话 Cookie，返回学习页。
2. 移动端：首次打开进 `/(auth)/login`，点「还没有账号？去注册」切到注册，成功后进 `/(tabs)` 首页。
3. 移动端退出在「我的」页点「退出」，清空本地 token 并回登录页。

## 验证入口

- 自动验证：有。
- `node scripts/smoke-pages.mjs account` — 320 / 390 / 402 / 430px 登录与注册无横向溢出、无站点导航，六调可试听且音频字节可访问；真实表单校验、密码显隐、注册 Cookie、登录错误重试与安全重定向。- `node scripts/smoke-runtime.mjs` — 断言「客户账号注册 / 登录态 / 进度写入与读取」：注册 201 并下发 `user_session` Cookie，`GET /api/account/me` 返回用户名。
- `node scripts/smoke-runtime.mjs` — 断言「POST /api/v1/auth/register 返回会话」与「refresh token 轮换并拦截复用」（旧 refresh token 复用返回 401 `token_reused`）。
- `node scripts/smoke-runtime.mjs` — 断言「同一账号在 web 与 mobile-api 互通」：Web 注册的账号可在移动端登录，两端读写的是同一份进度（已完成课次与复习卡片），移动端登出后旧 refresh token 刷新失败。
- `node scripts/migrate-accounts.mjs` — 幂等迁移旧库：合并 `mobile_users` 等旧表到统一表并删除旧表，重复运行结果一致（`node --test scripts/migrate-accounts.test.mjs` 覆盖）。
- `node scripts/smoke-runtime.mjs` — 断言「未携带 token 时受保护接口返回 401」。
- `npm test -w @viet/api` — `register-rate-limit.test.mjs`、`trust-proxy-config.test.mjs` 覆盖客户注册限流与可信代理；`admin-bootstrap-log.test.mjs` 覆盖管理员初始化日志不泄露密码。
- `npm test -w @viet/mobile-api` — `security.test.mjs` 覆盖限流、禁用账号 refresh、CORS 白名单、生产环境缺 `JWT_SECRET` 启动失败；`rows.test.mjs` 覆盖用户行解析。
- `npm test -w @viet/shared` — `src/server/password.test.ts` 覆盖新格式写入校验、两种旧格式校验、错误密码拒绝。

## 坑

- Web 与移动端已是同一套账号（`users`），但会话载体不同：Web 持 Cookie、移动端持 refresh token；登录后两端看到同一份进度，旧库升级前必须先跑 `node scripts/migrate-accounts.mjs`。
- 开发环境 `JWT_SECRET` 有默认值 `mobile-dev-secret`；`NODE_ENV=production` 时未设置会直接退出。`node scripts/preflight.mjs` 会报 FAIL。
- mobile-api 的 CORS 默认只放行本机 5173 / 5174 / 8081；其他来源需要显式设置 `CORS_ORIGINS`。
- 限流计数在进程内存里，重启即清零；多实例部署需在网关层统一限流。
- 绕过 `TRUST_PROXY` 测试时直接连本机端口，不要经代理，否则限流按代理 IP 计数。
