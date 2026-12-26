# 更新日志

## 0.14.0 (2026-12-26)
- **每个 bot 一个连接开关（持久化）**：面板每张应用卡片新增独立连接开关，状态存在 `<profile>/data/dsh-tongtianxia/workers.json` 的 `connect` 字段（缺省视为开启，旧配置文件无需迁移）。开启=允许连接（未运行则带调试端口启动，重启 DSH 也会自动连接）；关闭=**立即断开**（结束占用该 bot 调试端口的进程），启动时不再自动连接。
- 关闭后 fail-closed：`ttx_*` 对该 bot 返回「连接开关已关闭」，防卡死守护不再对其重启，`/pool`、`/scan` 与面板状态胶囊都会反映开关状态。
- 面板接口新增 `GET /ttx-bridge/api/connect`（读全部开关）与 `POST /ttx-bridge/api/connect { worker, enabled }`（翻转单个开关并即时执行动作），沿用同源校验 + `application/json` 校验；`POST /action` 同时支持 `connect` / `disconnect`。
- 新增 `lib/connection.js`（`isConnectEnabled` / `setConnectFlag` / `readConnectMap` / `toggleConnect` / `connectWorker` / `disconnectWorker` / `killPortOwner`），`index.js` 里原来内联的 `killPortOwner` 改由它提供，watchdog 复用同一实现。
- 测试：新增 `test/connect-switch.test.mjs`（默认开启、持久化读写、启动扫描跳过、扫描暴露开关、真实断连杀掉自建监听进程、HTTP 200/400/403/415 与跨请求持久化）。

## 0.13.0 (2026-12-25)
- **预设内置全部插件能力**：一统天下（PTC）预设声明从外部 `@local/dsh-tongtianxia-preset` 迁入本仓库 `cordis.patch.yml`，并随插件 bundle 一起发布；预设的 `plugins` 里新增 `tool-ttx-agent` 行（挂载本插件 `role: agent`），使用该预设的会话自动获得全部 16 个 `ttx_*` 工具且只在该预设内可见。
- 插件支持 `role: host | agent`：`host`（默认）只做面板、状态接口与后台服务，不再全局注册 `ttx_*`；`agent` 只注册全部 16 个 `ttx_*`，始终可用，不受宿主 panel 开关影响，也不启动重复的定时器/自动连接/守卫。
- 移除旧 `tongtianxia-guard` 守卫与对 `tools.restrict({deny})` 的依赖；工具作用域改由预设内挂载天然隔离。
- 预设 persona 与 `preset/skills/tongtianxia/SKILL.md` 更新：列出全部 16 个工具（含 `ttx_queue`、`ttx_probe`、`ttx_retry`、`ttx_gate` 等），统一把桌面 AI 工具称为 bot；技能目录改为从插件包相对解析，可移植。
- 测试：新增 `test/preset-scope.test.mjs`（agent 注册 16 / host 注册 0、bundle 接线、技能存在），`tools.test.mjs` 显式使用 `role: agent`。
- 面板文案：「全局桥接」改为「后台服务」（不再控制 ttx_* 工具可用性）。

## 0.2.0 (2026-12-24)
- 新增 WorkBuddy 适配器（端口 9440，环境变量 CDP 启动，选择器实测校准）。
- 新增审核硬门禁（持久化门禁、2 个不同审核者、最少 2 轮、≥2 APPROVE），ttx_ask/ttx_send 强制校验。
- 新增 ttx_gate 只读门禁查询、ttx_retry 换人重试（排除失败工人，按能力/成本/额度选下一个）。
- 新增任务级 skill 注入（skills/ 内置 4 个 SKILL，ttx_plan 自动选并拼入 brief；ttx_review 注入 reviewer-verdict）。
- 新增额度记账（parseCreditsUsed、creditsToday、dispatchCountToday）。
- 路由改为免费优先 + 收费自动兜底（costTier），收费不需要逐项授权。
- 修复桥核忙碌误判（可见停止按钮优先）、审核中断恢复（activeRound 复用）、部分回复不判卡死。
- 配套 @local/dsh-tongtianxia-preset（一统天下（PTC）预设 + ttx_* 守卫）。
- 配套 zaoba：WorkBuddy CDP 端口 9440，每日 08:00/12:30 定时签到已安装。

## 0.3.0 (2026-12-24 晚)
- 新增 Chatbox 适配器（端口 9450；textarea `[data-testid=message-input]` 支持；消息 `.user-msg`/`.assistant-msg`/`[data-testid=message-content]`）；实测 ask 返回「工作正常。」。
- 桥核 snapshot 支持 textarea 的 value 读取与可见停止按钮判忙。
- 额度知识表新增 chatbox（免费计划约 10,000 tokens/天）。

## 0.4.0 (2026-12-24 晚)
- 新增豆包（Doubao）桌面端适配器（端口 9451；页面匹配 doubao-chat/chat；tiptap 输入；聊天页发送按钮输入后才出现 -> lazySend；新对话快捷键 Ctrl+Shift+K；用户 send_message / 助手 receive_message / 内容 message_text_content）。实测 ask 5 秒返回「工作正常」。
- 桥核支持 lazySend（发送按钮懒加载）与 newChatHotkey（快捷键新建对话）。
- 工人池现在 4 家：Marvis / WorkBuddy / Chatbox / 豆包。


## 0.5.0 (2026-12-24 晚)
- 新增 AutoClaw（智谱）适配器（端口 9452；页面 zwork.html；textarea aria-label=给 AutoClaw 发送消息；focusClick 真实点击聚焦后 insertText 才生效；发送按钮输入后懒加载 aria-label=发送；用户 .msg.user / 助手 .msg.agent / 正文 .msg-content；实测 ask 6 秒返回并带「共消耗 N 积分 · Auto」）。
- 桥核新增 focusClick 选项；发送按钮可用性改为只看 disabled/aria-disabled/data-disabled（不再误判 Tailwind disabled: 前缀）。
- 工人池现在 5 家：Marvis / WorkBuddy / Chatbox / 豆包 / AutoClaw（AutoClaw costTier 2 收费兜底，Auto 0.40x 积分）。


## 0.6.0 (2026-12-24 深夜)
- 新增 TRAE CN 适配器（端口 9453；TRAE CN.exe --remote-debugging-port=9453；Agent solo-lite 页面；输入 .chat-input-v2-input-box-editable；发送 .chat-input-v2-send-button，用 useJsClick 才能触发；用户 section.user-message / 助手 .turn__agent-message / 正文 .agent-message-plan-flow）。实测 ask 6.1 秒返回「工作正常。」。
- 桥核新增 useJsClick 选项。
- 工人池现在 6 家：Marvis / WorkBuddy / Chatbox / 豆包 / AutoClaw / TRAE CN。


## 0.7.0 (2026-12-24 深夜)
- 新增商汤小浣熊适配器（端口 9454；raccoon-desktop://shell/local-agent/；tiptap 输入 .tiptap.ProseMirror；发送 button[aria-label=发送]；用户 .conversation-message.justify-end / 助手 .justify-start；正文 .desktop-message-markdown/.markdown-body；新建 button[aria-label=新建任务]）。实测 ask 8.1 秒返回「工作正常。」。
- 已安装的 7 个 AI 桌面应用全部接入工人池：Marvis / WorkBuddy / Chatbox / 豆包 / AutoClaw / TRAE CN / 商汤小浣熊。
- 额度知识表新增 raccoon（积分制，8033 积分，每日打卡首轮免积分）。


## 0.8.0 (2026-12-24 深夜)
- 新增持久化任务队列 lib/task-queue.js 与工具 ttx_queue（action: add/list/remove）：按「匹配工人额度过期紧迫度 → 成本档 → 优先级 → 任务分级」排序待办；队列文件在 profile data/dsh-tongtianxia/queue.json。
- 新增 test/task-queue.test.mjs；工具总数 16，预设守卫白名单同步并已重载。
- 新增 scripts/media-probe.mjs（每个工人内部串行、工人之间并行）用于图片/音频能力探针实测。


## 0.9.0 (2026-12-24 深夜)
- ttx_queue 新增 action=dispatch：自动走 ttx_plan →（T2 首次/T3 自动 ttx_review 双审）→ ttx_ask → 超时无回复自动 ttx_retry 换人一次；结果状态写回队列。实测 T1 翻译任务：Chatbox 未回复→自动换 Marvis → 60 秒内得到「你好世界，这是一次测试。」
- 修复 lib/adapters/index.js readWorkers：无 workers.json 时默认 7 家全部启用且各带正确端口（此前其它适配器会被误配到 9333）；readWorkers 现在与 DEFAULT_WORKERS 合并。


## 0.10.0 (2026-12-24 深夜)
- 重写一统天下插件界面（client.js）：自动扫描本机已安装 AI 桌面应用（桌面/开始菜单快捷方式 + 安装目录），逐应用卡片显示连接状态（已连接/忙碌/未连接）、当前模型、可用额度与今日已用、今日签到状态。
- 每个应用提供「连接」按钮（默认全部已连接时显示已连接；未连接点击触发带调试端口启动）与「每日领积分」按钮（WorkBuddy / TRAE CN 走 zaoba；其它显示不支持提示）。
- 宿主 API 新增 GET /ttx-bridge/api/scan 与 POST /ttx-bridge/api/action（type: connect / checkin）；新增 lib/scan-apps.js；面板每 15 秒自动刷新 + 刷新按钮。
- 新增 test/ui-api.test.mjs。


## 0.11.0 (2026-12-24 深夜)
- 界面美化：渐变 hero 头图、统计卡、彩色应用图标卡片、状态胶囊、双列额度指标、按钮悬停动效、响应式网格。
- 新增「自动领取设置」按钮 + 设置弹窗：开关、每日时间、上次自动执行记录；新增 GET/POST /ttx-bridge/api/autoclaim；宿主持久化 autoclaim.json 并每分钟检查、到点对 WorkBuddy/TRAE CN 自动跑 zaoba 签到（默认启用 08:00）。
- 测试新增 autoclaim API 验证。


## 0.11.1 (2026-12-24 深夜)
- 实机截图复查发现并修复：hero 区域被压成单行、副标题被 overflow:hidden 裁切 → hero 增加 minHeight 112 + padding，标题/副标题改用内联样式；截图确认副标题显示正常、布局恢复。
- 用 scripts/start-workers.ps1 重新拉起退出的 5 个客户端（Chatbox/Doubao/AutoClaw/TRAE/小浣熊），截图确认 7/7 已连接。
- 注意：重载插件后需要刷新 DSH 页面（Ctrl+R）才会加载新 client.js；刷新后侧栏入口切换正常。


## 0.11.2 (2026-12-24 深夜)
- 可移植性（可到别的电脑使用）：新增 lib/zaoba-dir.js，自动探测可选 zaoba（环境变量 DSH_ZAOBA_DIR/ZAOBA_DIR → 插件同级 zaoba/ → 当前目录 → 用户主目录）；找不到时每日签到禁用并提示，不影响其它功能。
- 安装路径全部相对化：lib/adapters/paths.js 的 LOCAL_APPDATA 替代写死的用户名路径；scripts/start-workers.ps1、README 同步。
- 重写 README：安装步骤（克隆 → DSH 插件 → 添加插件选目录）、首次连接、面板用法、默认端口、数据位置、16 个工具、已知边界。
- package.json files 补全 skills/scripts/test/CHANGELOG。


## 0.12.0 (2026-12-25)
- 启动自动扫描并连接：插件每次启动（含重载）后自动扫描本机已安装 AI 应用，逐个检查 CDP 状态；已连跳过，未连自动带调试端口启动（lib/startup-connect.js + 宿主 1.2s 后台启动钩子；单元测试设 DSH_TTX_NO_AUTOSTART=1 跳过）。新增 GET /ttx-bridge/api/startup。
- 防卡死机制（开关默认关闭）：新增 lib/watchdog.js；设置存 watchdog.json（enabled:false, stuckMs:900000）。开启后每 60s 检查，工人连续忙碌超阈值先软取消（cancelGeneration：点停止按钮/ESC），无效则按调试端口 PID 杀进程树并重新 launch，记录 lastRecovery；API GET/POST /watchdog；面板英雄区「🛡 防卡死：关/开」按钮 + 统计卡显示状态。
- ttx_retry：去掉 waitMs 参数（重任务可能超 1 小时）；内部等待上限从 30 分钟放宽到 24 小时；并在派发前补 authorizeDispatch 门禁校验，未过审返回 blocked:true 不触碰工人。
- 新增 test/watchdog.test.mjs；ui-api.test 覆盖 /watchdog /startup；tools.test 禁用自动启动。

