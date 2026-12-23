# Web 练习

## 这个功能是什么

Web 练习中心 `/practice`：五种题型（听词选义、听句选中文、听写句子、补全声调、中译越）以及课次内的随堂练习。

## 子功能

- 练习中心 `/practice`：选择题型、展示题量、答题过程与结束页得分。
- 题型模式：`listen-word`、`listen-sentence`、`dictation`、`untoned`、`translate`（见 `apps/web/src/pages/PracticePage.tsx`）。
- 判分：`packages/shared/src/quiz.ts` — 判分逻辑的唯一实现（web 与 mobile 共用同一份）：`normalizeAnswer`（大小写 / 首尾空白 / 首尾标点 / 连续空白归一）、`stripTones`（去声调、đ 的横杠与附加符号）、`checkFill` / `checkAnswer` / `evaluateAnswer`。
- 课次练习 `/lesson/:lessonId/practice`：课文练习 + 句子练习，完成后记录课次完成。
- 作答结果写入 api：`POST /api/account/progress/lesson` 与 `POST /api/account/progress/score`。
- 题库数据源（实时）：`/practice` 与课次练习页经 `apps/web/src/lib/useLiveContent.ts` 每次进入都实时请求 `GET /api/content`（`cache: 'no-store'`），解析与筛选纯函数在 `apps/web/src/lib/liveContent.ts`；与 admin 后台编辑的是同一份 SQLite 内容，后台改完刷新/再进练习页立刻生效。加载中显示「正在加载练习题…」，接口失败显示「练习题加载失败」+ 错误文案 + 「重试」，词句都为空显示「题库还是空的」——不会白屏，也不会静默回退到静态常量。

## 用户路径

1. 登录后从首页练习 dock 或导航进入 `/practice`。
2. 选择题型（如「听写句子」），点开始。
3. 选择题点选即判分，无需再点提交；填空题输入越南语后提交。判分后不自动跳题，可重听/查看正确答案再主动下一题。
4. 看到对错反馈与正确答案，走完全部题目后出现「本组得分 X / N」与「去复习 →」。

## 验证入口

- 自动验证：有。
- `npm test -w @viet/shared` — `packages/shared/src/quiz.test.ts` 覆盖 `stripTones` 的声调/附加符号/đ 处理、`normalizeAnswer` 的大小写与空白/标点归一、`checkFill` 的 accept 备选、`checkAnswer` 在 `exact` 与 `toneless` 两种模式下的对错判定（多音节、全拼无声调、部分正确、多词、首尾标点）。
- `npm test -w @viet/web` — `apps/web/src/lib/liveContent.test.mjs` 覆盖实时取数层：接口 500 抛错（不回退静态内容）、响应结构非法抛错、合法内容解析与空态判定、按课次筛选句子 / 所属单元 / 下一课。
- `node scripts/smoke-pages.mjs live-content` — 无头 Chrome + 真实 api + 直接改临时库内容：后台改句子后从首页经 SPA 跳转进课次练习页（不刷新整页）出现新句子并作答；裁剪词表为唯一新词后 `/practice` 只出该词且判对（证明题目来自接口数据）；清空词句后显示「题库还是空的」；停掉 api 后显示「练习题加载失败」+「重试」且无题目。
- `node scripts/smoke-pages.mjs practice` — 无头 Chrome 逐个题型走一遍：`listen-word`、`listen-sentence`、`dictation`、`untoned`、`translate` 都答题，选择题点选即判分、填空题提交，断言对错反馈文案（`✓ 答对了` / `✗ 再听一遍试试`）、答错时展示 `正确答案：`、结束页 `本组得分 X / N` 与答对次数一致、`去复习` 入口存在；`untoned` 题型输入去掉声调的文本必须判对。
- `node scripts/smoke-runtime.mjs` — 断言「客户账号注册 / 登录态 / 进度写入与读取」：覆盖练习结果写入的 `progress/lesson`、`progress/score` 与读回。
- `node scripts/smoke-web.mjs` — 首页真实渲染断言（复习入口与六调琴键）。
- `node scripts/smoke-pages.mjs responsive` — 390px 练习页无横向溢出，手机导航/翻译浮球与更多菜单可用。
- `bash scripts/verify.sh` — 完整验证入口（包含以上全部）。

## 坑

- 判分口径：`exact` 模式按 `normalizeAnswer` 归一后**严格比对**（保留声调）；`toneless` 模式按 `stripTones` 去调后比对，用户输入不带声调（如 `xin chao` 对 `xin chào`）也算对（主人 2026-12-21 拍板）。因此「补全声调」题型现在输入去掉声调的字母就判对，原来的「✗ 字母对了，声调还没写对」提示已随之删除。改判分规则要同步 `packages/shared/src/quiz.test.ts` 与 `docs/feature-map/mobile-learning.md` 里的文案。
- `stripTones` 不去标点（`Xin chào!` → `xin chao!`），只去声调与附加符号；`normalizeAnswer` 只去首尾标点，内部标点保留。
- 练习页需要登录（`RequireAuth`），未登录直接访问 `/practice` 会跳登录页；`smoke-pages.mjs` 先注册账号并通过 CDP 注入 `user_session` Cookie。
- 题目从接口返回的词库/句库随机抽样：自动化断言不依赖具体题目，而是按当前题目实时读答案（中译越按中文释义反查越南语）或断言反馈的合法集合。
- 练习链路（`PracticePage.tsx`、`LessonPracticePage.tsx`、`SentencePractice.tsx`）不得再引用静态内容模块（`../content/vocab`、`../content/sentences`、`../content/curriculum`），由结构规则 `web-practice-live-content` 拦截。其余页面（首页、词汇、复习、进度、冒险地图、`SentenceSection` 句子区）仍从启动时 `hydrateContent()` 写入的同一份内容绑定读取（API 不可用时那里才回退静态常量），不在本单元范围内，已记账。
- 无头 Chrome 没有语音设备，播放按钮存在但不发声；断言只看反馈与得分，不断言音频。
- 练习中心不写课次完成，只写练习成绩；课次完成在 `/lesson/:lessonId/practice` 的「完成本课，盖章打卡」里写。
