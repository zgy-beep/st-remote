# st-remote v0.1.6 显示与滚动验收记录

本记录区分**自动/模拟证据**与**真实手机实机验收**。本轮没有实体手机、真实模型或 ComfyUI，因此真实手机上的滚动手感、触摸合成、弱网和柏宝绘整链生成仍由独立验收确认；不把桌面 Chrome 触屏模拟写成实机通过。

交付 PR：[zgy-team/st-remote#2](https://github.com/zgy-team/st-remote/pull/2)（保持 OPEN、未合并，等待独立验收）。

## 环境与固定 fixture

- 基线：`a1a720a`（v0.1.5），工作分支 `fix/mobile-render-scroll-v0.1.6`。
- 浏览器：Google Chrome `158.0.8127.108`，Playwright `1.65.1`，headless；视口 `390×844`、DPR 2、`isMobile=true`、`hasTouch=true`，CDP CPU 4× 降速，本机回环 HTTP。
- Fixture：`st-remote-long-multimage-v1`，64 轮共 128 条消息，尾部渲染 30 条；可见 15 条角色回复各带 2 张 600×900 PNG（约 1.61MB/张，30 张），更早楼层的图片元数据也随整份聊天传输。每条含长正文、Markdown、自定义隐藏块和柏宝绘标签；另备独立 `late_01.png` 用于到达对照。
- 原始 JSON：[baseline.json](baseline.json) · [after.json](after.json)。命令：`ST_REMOTE_EXT_ROOT=<旧/新扩展目录> CPU_THROTTLE=4 node st-remote-poc/tests/benchmark.mjs`。
- 表中「长任务」来自 `PerformanceObserver('longtask')`；帧时间为页面 `requestAnimationFrame` 间隔（受 CPU 降速影响，基线刷新率约 18.7ms）；字节来自 CDP `Network.loadingFinished.encodedDataLength`，包含图片。

## 修前/修后原始测量

| 场景 | 版本 | 请求数 | 传输字节 | 长任务数 / 最大 ms | 帧 p95 / 最大 ms | >25ms 帧 | DOM 新增/删除节点 |
|---|---|---:|---:|---:|---:|---:|---:|
| 打开面板并渲染 30 条 | 修前 | 32 | 48,781,579 | 1 / 129 | 18.9 / 213.8 | 5 | 30 / 30 |
| 打开面板并渲染 30 条 | 修后 | 4 | 3,621,622 | 1 / 68 | 50.2 / 233.4 | 5 | 30 / 2 |
| 空闲轮询 9 秒 | 修前 | 8 | 1,582,960 | 0 / 0 | 18.7 / 18.8 | 0 | 0 / 0 |
| 空闲轮询 9 秒 | 修后 | 5 | 1,610 | 0 / 0 | 16.8 / 16.9 | 0 | 0 / 0 |
| 连续上下触摸滚动 | 修前 | 14 | 2,770,180 | 0 / 0 | 18.7 / 18.9 | 0 | 0 / 0 |
| 连续上下触摸滚动 | 修后 | 6 | 1,932 | 0 / 0 | 16.8 / 33.3 | 1 | 0 / 0 |
| 新回复到达 | 修前 | 2 | 401,438 | 0 / 0 | 18.7 / 18.8 | 0 | 2 / 2 |
| 新回复到达 | 修后 | 2 | 401,438 | 0 / 0 | 16.8 / 33.3 | 1 | 2 / 2 |
| 对应新图到达 | 修前 | 3 | 2,014,604 | 0 / 0 | 18.7 / 35.2 | 1 | 1 / 1 |
| 对应新图到达 | 修后 | 3 | 2,014,604 | 0 / 0 | 16.8 / 16.9 | 0 | 5 / 4 |

补充原始值：

- 单次基准顺序中，新回复可见耗时修前 `877ms`、修后 `594ms`（包含 2.2 秒轮询相位差，不能当成稳定延迟保证）；新图可见 `1917ms` → `1901ms`。
- 修前打开阶段 30 张图全部请求；修后只加载贴底可见的 2 张，滚动过程按视口继续加载。会话结束共加载 `29` 张 → `3` 张，隐藏块泄露 `true` → `false`，日志正文泄露均为 `false`。
- 打开阶段主线程长任务 `129ms → 68ms`；传输量 `48,781,579 → 3,621,622` 字节（约 -92.6%），请求 `32 → 4`。修后把 30 条历史分批挂载，因此打开期间短卡顿帧比修前集中一次大卡顿多，p95 为 `50.2ms`；最大帧约 `233ms`。
- 空闲 9 秒内整包聊天请求由 4 次降为 0 次；传输量 `1,582,960 → 1,610` 字节（约 -99.9%）。
- 连续滚动阶段两者都没有长任务；修前没有 >25ms 帧，修后有一次 `33.3ms` 短帧，因此不宣称桌面模拟复现或消除了实体手机掉帧。修后因空闲轮询只传版本，传输量 `2,770,180 → 1,932` 字节。**桌面 headless 没有复现用户报告的手机滚动掉帧**，所以不把猜测写成实测根因。源码与尺寸证据确认修前存在 `.nvui-panel-body` 和 `.nvui-remote-stream` 双层滚动，且打开时一次挂载 30 张约 48MB 图片；修后聊天页签只保留预览区一个滚动容器，并避免加载不可见旧图。

## 改动对应证据

1. **显示转换独立且安全**：新增 `extension/display.js` 与 `extension/native-display.js`；按 SillyTavern 1.19.0 `06bde939f` 源码对齐 `messageFormatting` 的 `MessageFormatter` hooks、`getRegexedString`、`fixMarkdown`、官方 Showdown converter、DOMPurify 与风格标签步骤。显示过滤的 placement 与 depth 由**最新远端快照**按酒馆同口径计算：用户为 `USER_INPUT`、`extra.type === 'narrator'` 为 `SLASH_COMMAND`、其余为 `AI_OUTPUT`；depth 按快照内非 system 楼层计算。手机自身旧 `chat` 不参与过滤。原文仅用于楼层识别、同 swipe 配图匹配和发送结果校验，不写回。
2. **深度与类型缓存失效**：显示签名包含快照 placement、narrator 类型和 depth。若启用的仅显示正则没有任何 `minDepth/maxDepth` 深度条件，则 depth 不可能改变输出，索引层省略 depth 以避免无意义全量重排；一旦存在深度规则，深度变化会使对应楼层缓存失效并重新格式化。规则变化同时改变设置代次。
3. **原生显示真实验证**：`tests/native-render-regression.mjs` 在隔离数据目录、真实 SillyTavern 1.19.0 页面加载本扩展，先比较初始快照输出与官方 `messageFormatting` 逐行一致；再验证正常文本、Markdown `<strong>`、全局仅显示正则、角色仅显示正则、柏宝绘当前托管的 `markdownOnly` 标签占位正则、当前 swipe 图（不显示旧 swipe 图）、运行时修改规则缓存失效、原文数组不变、DOM/标题/日志无隐藏原文。随后**手机页不刷新**，电脑端直接向聊天文件追加 2 轮共 4 个楼层：手机真实酒馆 `ctx.chat.length` 保持 `3`、文档标记不变，面板变为 `7` 楼；旧楼的 `minDepth=maxDepth=5` 规则在深度 `1→5` 后显示 `[深度5显示生效]`，新旁白楼仅存在于远端快照（手机旧 `chat[5]` 不存在）却按 `SLASH_COMMAND` placement 应用 `[旁白类型显示生效]`。结果：通过，0 个 pageerror。
4. **聊天轻量化**：服务端 `observe` 附带聊天文件 `size/mtime/ctime` 版本（拒绝路径穿越）；手机先取 `observe`，版本未变不调用 `/api/chats/get`。版本变化才取一次官方完整快照，因为 ST 1.19.0 的聊天读取接口没有官方分页/增量协议；新回复阶段仍传 `401,438` 字节。显示结果按楼层缓存，规则与相关深度变化会失效。
5. **图片与位置**：旧图使用固定画幅占位和 `IntersectionObserver` 视口按需加载；晚到旧图只增改对应楼层的图卡。新增测试标记既有行节点，验证晚到旧图/上方阅读时新消息不重建该行、位置误差 ≤1.5px、贴底才跟随。
6. **生命周期**：关闭面板、后台/锁屏时取消手机在途读取；离线保留画面；恢复后只读取并补齐，不重新入队。新测试验证离线期间电脑直接新增一轮后，恢复显示文字与图，发送计数不再增加。

## 自动与模拟测试覆盖

| 命令 | 覆盖 | 结果 |
|---|---|---|
| `node --test st-remote-poc/tests/core.test.mjs` | 队列去重/过期/回执未知、快照与 swipe 配图、版本接口、路径穿越、快照类型/depth 元数据与缓存签名、原生入口与两级安全降级 | 通过（11 项） |
| `node st-remote-poc/tests/browser_regression.mjs` | mock ST 双端连续 3 轮、每条只执行一次、手机不刷新、电脑接单后不点、先过滤文本再图、草稿；切聊天、断网期间外部新增与恢复不重发；长聊天/多图 lazy、晚到旧图只改单楼、向上阅读锚点、贴底跟随、历史/贴底滚动 | 通过 |
| `node st-remote-poc/tests/native-render-regression.mjs` | 真实 SillyTavern 1.19.0：初始输出与原生 `messageFormatting` 对齐、全局与角色规则、柏宝绘标签占位、当前 swipe、显示规则变更；**手机不刷新、电脑新增 4 楼**后的 depth 重算、新旁白类型 placement、手机 `ctx.chat` 保持旧长度、原文不变、无日志泄漏 | 通过 |
| `node st-remote-poc/tests/benchmark.mjs` | 同设备/浏览器/CPU 条件与同 fixture 的修前、修后请求/字节/长任务/帧/DOM 原始对比 | 已记录上表 |

## 仍待独立实机验收

- 真实手机的型号、系统浏览器/WebView、触摸滚动合成与 GPU 性能；本轮只有 Chrome 桌面触屏模拟。
- 真实模型回复、真实柏宝绘自动生成/写回/ComfyUI 时机；本轮显示回归注入与真实柏宝绘同形规则及图片指针，双端回归使用 mock 生图文件。
- 真实弱网/切换 Wi-Fi/锁屏后的浏览器行为与长时间内存曲线。
- UI Kit v3.1.1 未发现需要单独提 issue 的缺陷；嵌套滚动来自本插件同时在面板 body 与预览区启用滚动，已用插件样式限定为单滚动区，未修改随包 UI Kit。

本 PR 不合并，等待上述独立验收。

## 提交

- `5bea02593c559bdb9aa615b420417595f8968a74` — test: add long-chat multi-image scroll benchmark
- `b0477dbdc5d278790802e05e5529048ef36bf51e` — fix: render remote replies through native display pipeline
- `2ec7abd09c61944938e77c705ec0be182a7e33a8` — perf: avoid full chat reloads and lighten remote scrolling
- `fc4e50e20113e91a51bf5967e3de22e3320e0cec` — test: cover native display and remote lifecycle regressions
- `600dc48dde07338fb19cda5cb8e141905412c181` — chore(release): prepare st-remote v0.1.6
- `bd857c4fa3ae04ea2f7f3daeeb1b4646709dec33` — fix: scope display filters to remote snapshot type and depth
- `ff2f2128db262d13a4fbe4090b40c401348a6e5e` — test: verify stale phone depth and narrator rendering
