# Admin 后台编辑

## 这个功能是什么

内容中后台 `/admin`：管理员登录后管理单元、课程、词汇、句子、发音、音频、站点配置、回收站与客户账号。

## 子功能

- 登录 `/admin/login`：管理员账号（`ADMIN_USERNAME` / `ADMIN_PASSWORD`，首次启动创建）。
- 总览 `/admin`：内容计数与音频就绪数（`GET /api/admin/overview`）。
- 课程内容编辑：`/admin/units`、`/admin/vocab`、`/admin/sentences`、`/admin/pronunciation`（增删改、排序、引用检查）。
- 音频管理：`/admin/audio`（系统女声/男声试听、明确的人声试听与录音、重新生成、启用/停用）。
- 站点配置：`/admin/config`（默认音色、背景图等）。
- 回收站：`/admin/trash`（软删除内容的恢复）。
- 客户管理：`/admin/customers`、`/admin/customers/:id`（查看客户账号与进度）。
- 写入接口在边界校验枚举与 JSON 字段，行解析走 `apps/api/src/rows.ts`。

## 用户路径

1. 打开 `http://localhost:5174/#/admin/login`，输入管理员账号密码登录。
2. 进入 `/admin` 总览，看到单元/课程/词条/音频计数。
3. 点左侧菜单进入「单元」「词汇」「句子」「发音」「音频」「配置」「回收站」「客户」。
4. 在列表里新增/编辑/删除，删除的内容进回收站，可在回收站恢复。

## 验证入口

- 自动验证：有（真实登录、九项导航、总览、词条编辑弹窗、纸白筛选浮层与键盘操作、手机导航、回收站恢复接口与登录页渲染均有自动验证）。
- `node scripts/smoke-admin.mjs` — 独立临时数据库 + 无头 Chrome：真实管理员登录、总览与全部导航、词条编辑弹窗 Esc/焦点、客户即时筛选与统一选择菜单、全量音频生成确认、真实系统音试听/停止、人声播放入口、390px 抽屉导航与表格滚动；不改写本地真实库。
- `node scripts/smoke-runtime.mjs` — 断言「管理员登录与后台总览」：`POST /api/auth/login` 返回 200 并下发 Cookie，`GET /api/admin/overview` 的单元/课程计数与内容一致且 `audio.ready > 0`。
- `node scripts/smoke-web.mjs` — 断言「admin 登录页真实渲染」：无头 Chrome 访问 `/#/admin/login` 渲染出登录表单。
- `npm test -w @viet/api` — `test/trash-restore.test.mjs` 覆盖后台写入校验、软删除与回收站恢复；`test/rows.test.mjs` 覆盖后台登录。
- `node scripts/check-db.mjs` — 只读校验 `admin_users`、`admin_sessions`、`units`、`lessons`、`vocab`、`sentences`、`pronunciation`、`config` 等表行字段。

## 坑

- 后台用 hash 路由：地址是 `http://localhost:5174/#/admin/...`，不要用 path 路由去 curl 静态服务器。
- `ADMIN_PASSWORD` 只在首次启动、`admin_users` 为空时用于创建账号；已有账号时改环境变量不会改密码。默认弱密码 `admin123` 仅用于开发，生产必须显式设置（`node scripts/preflight.mjs` 会检查）。
- 后台写接口需要登录 Cookie，且 session 7 天过期；403/401 先检查 Cookie。
- 删除是软删除（`deleted_at`），回收站恢复前同 id 记录仍在库里；直接查库会看到 deleted 行，不是脏数据。
- 敏感配置（`JWT_SECRET` 等）不在后台可编辑范围内。
