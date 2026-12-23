# 音频

## 这个功能是什么

课程音频的索引、生成、上传与播放：api 与 mobile-api 各自暴露音频索引和音频字节接口，后台负责重新生成/上传/启用状态。

## 子功能

- 音频索引：`GET /api/audio/index`（api）与 `GET /api/v1/audio/index`（mobile-api，需 Bearer token）。
- 音频字节：`GET /api/audio/:id` 与 `GET /api/v1/audio/:id`。
- 音频生成：`npm run audio:generate -w @viet/api` 走 `apps/api/scripts/generate-audio.ts`（msedge-tts，产物写入 `apps/api/data` 相关目录）。
- 后台音频页 `/admin/audio`：查看状态、重新生成单条/全部、上传录音、切换启用。
- 音频表 `audio_assets` 由 `apps/api/src/rows.ts` 解析校验。

## 用户路径

1. 学习端播放课文/词条音频时，前端先取 `GET /api/audio/index` 拿到路径，再请求对应音频字节。
2. 移动端在 `AudioButton` 中带 token 请求 `/api/v1/audio/index` 与 `/api/v1/audio/:id`；音频字节下载完成后交给播放器，iOS 播放启用 `playsInSilentMode`，播放期间显示加载状态，失败显示可关闭的提示。
3. 管理员在 `/admin/audio` 选择「重新生成」或上传文件，刷新状态。

## 验证入口

- 自动验证：有。
- `node scripts/smoke-runtime.mjs` — 断言「音频索引指向可播放的真实音频字节」：索引非空，取第一条路径请求后 HTTP 200 且字节数 > 1000。
- `node scripts/smoke-runtime.mjs` — 断言「移动端音频索引指向可播放的真实音频字节」：mobile-api 同样校验索引与字节。
- `node scripts/smoke-runtime.mjs` — 断言「管理员登录与后台总览」要求 `overview.audio.ready > 0`。
- `node scripts/check-db.mjs` — 只读校验 `audio_assets` 行字段合法。
- `npm test -w @viet/mobile` — 覆盖鉴权音频字节下载、非 200 拒绝与 base64 转换。
- `node scripts/smoke-mobile-web.mjs` — 检查播放按钮的加载/失败反馈及音频字节；无头 Chrome 不证明真机出声。
- 原生验收：SDK 58 的 Expo Go 与 iPhone 模拟器已真实注册测试账号，点击首页发音按钮后依次呈现「正在准备越南语发音」「停止越南语发音」，证明原生音频加载与播放状态已启动。
- 真机验收：在实体 iPhone 点击词条发音，确认实际听到声音；断网时显示失败提示。模拟器播放状态不能替代实体设备扬声器验收。

## 坑

- 音频文件不进 git，开发环境首次 clone 后需要先跑 `npm run audio:generate -w @viet/api`，否则「音频尚未就绪」或字节过小。
- 重新生成依赖外网访问微软 TTS，离线环境会失败；失败时后台把状态标成失败而不是抛错。
- mobile-api 的音频接口需要 Bearer token，未带 token 返回 401，不要误判为音频缺失。
- 音频索引路径是相对路径，必须拼上对应服务（api 或 mobile-api）的 base，不能混用端口。
