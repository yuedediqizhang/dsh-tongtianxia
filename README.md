# 一统天下（dsh-tongtianxia）

DSH 为主控，把多个免费 AI 桌面应用接入同一张任务板统一派发。

## 定位

- **不反代、不破解**：用官方客户端 UI 经 CDP 桥接驱动，省成本且规避封号风险。
- **工人池**：每个工人（Marvis / WorkBuddy / 豆包…）内部单通道串行，跨工人并行。
- **桥核通用**：`lib/bridge-core.js` 不含任何具体应用逻辑；新工人 = 一个适配器文件（选择器 + 启动规格）+ 注册表一行。

## 工具（9 个，左侧栏「一统天下」开关开启后全局注册）

| 工具 | 作用 |
|---|---|
| `ttx_status` | 检查工人池健康（CDP 可达 / 界面就绪 / 忙碌 / 消息数） |
| `ttx_launch` | 确保工人客户端带调试端口启动 |
| `ttx_new_chat` | 工人客户端新建对话 |
| `ttx_send` | 当前会话续发任务（执行令 / 返工单） |
| `ttx_ask` | 新开对话 + 发送 + 等待最终回复（独立任务首选） |
| `ttx_read` | 只读读取工人当前会话消息 |
| `ttx_workers` | 工人注册表 + 池状态总览（派发前先看） |
| `ttx_enable` / `ttx_disable` | 把工人加入 / 移出池子 |

## 目录

```text
index.js            插件入口（工具注册 + 全局开关）
client.js           左侧栏「一统天下」面板（同源 /ttx-bridge/api）
lib/bridge-core.js  通用 CDP 桥核（连接/快照/输入/发送/稳定回复检测/读取/启动）
lib/adapters/       工人适配器（marvis.js 为第一个）
lib/mode.js         全局开关持久化 + Web API
```

## 接入新工人

1. `lib/adapters/<name>.js` 导出适配器：`pageMatcher`（选哪个页面）、`selectors`（输入框/发送/消息节点）、`launch`（安装目录/exe/进程名/端口参数）、`capabilities`、`quota`、`sessionPolicy`。
2. `lib/adapters/index.js` 的 `ADAPTERS` 注册一行。
3. `ttx_enable -- <id>` 加入池子。

## 已知边界

- 选择器随客户端版本变化：`ttx_status` 报 `composer.found=false` 时更新对应适配器。
- 无取消能力：超时后只读等待，禁止立刻重发同一任务。
- 额度台账 / 审核门禁 / 卡死换人 / 能力矩阵由上层编排 skill（marvis-lead 预设演进）承担。

许可：MIT。

## 审核硬门禁（2026-12-24 起）

- `ttx_plan({task, taskId})` 会为任务创建持久化门禁（`<profile>/data/dsh-tongtianxia/runs/live/gates/<taskId>.json`），记录分级、briefHash。
- T1 可免审；T2 首次派发必审；T3 必审。
- `ttx_review({taskId, brief, task})`：必须 2 个不同空闲工人；自动最多 2 轮；每轮记录投票；满 2 轮且累计 ≥2 APPROVE → 门禁 passed。
- `ttx_ask` / `ttx_send` 现在必须带 `taskId`，且门禁已通过（或免审）、text 的 sha256 与审核时 brief 一致，否则返回 `blocked:true` 不触碰工人桌面。
- 只有 Marvis 一个工人时无法完成双审，需要再接一个工人（如 WorkBuddy）。

## 专属 Agent 预设

- 配套包：`D:\本机游戏\dsh-tongtianxia-preset`（`@local/dsh-tongtianxia-preset`）。
- 预设名：**一统天下（PTC）**，与内置 ptc 同构（只直接调用 run_code），persona 强制走 plan → review → ask 流程。
- `tongtianxia-guard`：只允许该预设下的 Agent 使用 ttx_* 工具；其它 Agent 全部 deny（已实测：普通会话 SDK 里 ttx_* 不可见）。
- 使用：新开会话 → 预设选择「一统天下（PTC）」→ 用中文下达任务。

## 任务级 Skill 注入（2026-12-24）

- 技能库目录：`skills/<id>/SKILL.md`（YAML frontmatter：name/description/triggers/phase/always）。内置：worker-discipline（所有任务）、research-evidence（调研/对比/ASR…）、code-delivery（代码/脚本/修 bug…）、reviewer-verdict（审核）。
- `ttx_plan` 按任务文本 + 关键词自动选出相关 skill，把**完整正文**拼进 brief 的 `## Injected Skills` 段（plain text，所有客户端通用，无需工人安装）。可选参数：`skills: [id...]` 强制追加、`injectSkills:false` 关闭。
- `ttx_review` 自动注入 `phase: review` 的 skill（reviewer-verdict：不调工具、直接以 VERDICT 开头回复）。
- 自定义技能：在 `skills/` 下新建目录 + SKILL.md 即可被自动发现。

## 模型与额度策略（2026-12-24）

- 免费优先、收费兜底、**收费无需授权**：`pickWorker` 先按 `costTier`（0 免费 / 1 订阅包含 / 2 按量计费）排序，再按过期紧迫度与能力矩阵；没有空闲免费工人时自动用收费工人（`paidFallback:true` 标示）。只拦截需要**新购买/充值/订阅**的交易，不拦截已可用的付费模型。
- 当前实测：Marvis 免费账号模型 = 「省心组合」（仅路由 Hy4.1 flash / DeepSeek V4.1 flash）；WorkBuddy 已切到唯一 0.00x 限时免费的 Hy4.1 flash。
- 用量记账：bridge 回复带 `usageText`（WorkBuddy 的「已消耗 x」），`ttx_ask/ttx_send/ttx_review` 自动 `parseCreditsUsed` 后写入 `quota.json`（`dispatchCountToday` / `creditsToday`），`ttx_quota` 可查看。

## WorkBuddy 适配器

- 端口 9440（Marvis 9333，互不冲突）；必须用环境变量 `WORKBUDDY_REMOTE_DEBUGGING_PORT` 启动并剥掉 `ELECTRON_RUN_AS_NODE`（bridge-core 的 launch 已支持 `portEnv`/`stripElectronEnv`）。
- 选择器：输入 `.cr-input-container [contenteditable="true"]`；发送 `.cr-send-button`（aria-label=发送）；消息 `.cr-frame--right`（用户）/ `.cr-frame--left`（助手）；正文 `.cr-markdown`。
- 实测（WorkBuddy 5.13.2，账号 free）：新会话发送→约 9 秒稳定回复→read 读回正确。
- 注意：WorkBuddy 收到审核请求时倾向先“查环境”而返回进度文本（NO_VERDICT），已通过注入 reviewer-verdict skill + 审核提示词强化要求直接给 VERDICT 缓解。
## 换人重试与每日签到（2026-12-24 晚）

- `ttx_retry({ taskId, failedWorker, reason?, waitMs? })`：工人在门禁通过后超时无回复或明确做不了时，排除该工人，按能力+成本免费优先+额度过期选下一个空闲工人，用门禁里保存的原 brief 重新派发；结果写入门禁 `retries` 与额度台账。
- WorkBuddy 每日签到：zaoba 计划任务 `ZaobaDailyCheckin`（08:00）与 `ZaobaDailyCheckin2`（12:30 补跑）已安装；WorkBuddy `cdpPort=9440`；2026-12-24 实测 `today_checked_in=true`，连续 66 天，今日奖励 100 credits，累计 6600。
- `ttx_gate({ taskId })` 可看门禁轮次/投票/是否可恢复。


## Chatbox 适配器（0.3.0）

- 端口 9450；`Chatbox.exe --remote-debugging-port=9450`；安装目录 `%LOCALAPPDATA%/Programs/Chatbox`。
- 选择器：输入 `textarea[data-testid="message-input"]`；发送 `button[data-testid="message-send"]`；新建 `[data-testid="new-chat-button"]`；用户 `.user-msg`；助手 `.assistant-msg`；正文 `[data-testid="message-content"]`。
- 实测（Chatbox 1.25.1，Chatbox AI 免费基础档，GLM-5.4）：ask 返回「工作正常。」16 秒；回复含 `Chatbox AI (glm-5.4) · 1154 tokens`。
- 注意：输入框是 textarea（桥核已支持读 value）；模型面板打开时会挡住发送按钮，需先点空白处关闭。当前用基础档 GLM-5.4；免费计划约 10,000 tokens/天。


## 豆包适配器（0.4.0）
- 端口 9451；启动 `Doubao.exe --remote-debugging-port=9451`；目录 `%LOCALAPPDATA%/Doubao/Application`。
- 页面要匹配 `doubao-chat/chat`（`doubao-launcher/chat` 是启动页，别选错）。输入 `.tiptap.ProseMirror`；发送 `[data-testid="chat_input_send_button"]`（输入文字后才出现，适配器设 lazySend:true）；新对话用快捷键 Ctrl+Shift+K（newChatHotkey）。用户消息 `[data-testid="send_message"]`；助手 `[data-testid="receive_message"]`；正文 `[data-testid="message_text_content"]`。
- 实测：新对话→发送「请只回复四个字：工作正常。不要调用工具。」→ 5.1 秒收到「工作正常」，read 读回正确。
- 模型为豆包「自动」免费桌面档；免费额度以官方为准。



## AutoClaw 适配器（0.5.0）
- 端口 9452；`AutoClaw2.exe --remote-debugging-port=9452`；安装目录 `%LOCALAPPDATA%/Programs/AutoClaw2`。
- 选择器：输入 `textarea[aria-label="给 AutoClaw 发送消息"]`（需真实鼠标点进 textarea 才能 insertText → adapter.focusClick=true）；发送 `button[aria-label="发送"]`（输入后出现 → lazySend）；新建 `button[aria-label="新建任务"]`；用户 `.msg.user`；助手 `.msg.agent`；正文 `.msg-content`。
- 实测：ask 约 6 秒返回「一切正常」，回复带 `共消耗 5 积分 · Auto`（Auto 0.40x 计费，账户积分约 1.03 万）。
- 已登录账号（Coding Plan）；costTier=2：免费工人优先，AutoClaw 作为收费兜底。



## TRAE CN 适配器（0.6.0）
- 端口 9453；`Trae CN.exe --remote-debugging-port=9453`；目录 `%LOCALAPPDATA%/Programs/Trae CN`。
- 页面是 `solo-lite.html`（Agent 模式）；输入 `.chat-input-v2-input-box-editable`；发送 `.chat-input-v2-send-button` —— 需 adapter.useJsClick=true（CDP 鼠标点击不触发，要用 JS click()）；新任务 `.task-list-new-task-item`；用户 `section.user-message`；助手 `.turn__agent-message`；正文 `.agent-message-plan-flow`。
- 实测（免费档，账号 550 积分）：发送「请只回复四个字：工作正常。」→ 6.1 秒返回「工作正常。」，积分 550→549（约 1 积分/次）。



## 商汤小浣熊适配器（0.7.0）
- 端口 9454；`商汤小浣熊.exe --remote-debugging-port=9454`；目录 `C:/Program Files/@raccoonoffice-desktop`。
- 页面 `raccoon-desktop://shell/local-agent/`；输入 `.tiptap.ProseMirror`；发送 `button[aria-label="发送"]`；新建 `button[aria-label="新建任务"]`；用户消息 `.conversation-message.justify-end`、助手 `.conversation-message.justify-start`；正文 `.desktop-message-markdown, .markdown-body`。
- 实测：发送→约 4~8 秒返回「工作正常。」（页面显示 用时 4 秒、消耗约 5 积分；账户 8033 积分，有每日打卡首轮免积分）。



## 任务队列 ttx_queue（0.8.0）
- `ttx_queue({action:'add', task, id?, priority?})` 入队；`action:'list'` 列表（按匹配工人额度过期紧迫度 → 成本档 → 优先级 → 分级排序）；`action:'remove', id` 移除。
- 存储位置：`<profile>/data/dsh-tongtianxia/queue.json`。只是排队视图，不自动派发；派发仍走 ttx_plan → ttx_review → ttx_ask。
- 排序规则：任务会被路由到哪个工人，就先看那个工人的免费优先与额度过期紧迫度（越近越靠前），再按 priority（数字大优先）、分级（T3>T2>T1）、创建时间。



## 队列自动派发（0.9.0）
- `ttx_queue({action:'dispatch', id, firstDispatch?, waitMs?, reviewWaitMs?})`：对队列项执行完整链路：`ttx_plan` 建单 → 若门禁需要审核则自动 `ttx_review`（2 个不同空闲工人、最多 2 轮）→ `ttx_ask` 派发到匹配工人 → 若超时且无回复自动 `ttx_retry` 换人一次 → 结果写回队列（dispatched / dispatch_failed / review_blocked / plan_failed）。
- 实测：T1 翻译任务先派 Chatbox 未在 60 秒内回复，自动换到 Marvis，得到回复并置为 dispatched。
- 注意：dispatch 是同步长调用（审核+回复可能要数分钟）；在 run_code 中请用大 timeout 或后台作业。

