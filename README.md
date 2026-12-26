# 一统天下 · dsh-tongtianxia

> DeepSeek Harness（DSH）插件：把本机多个 AI 桌面应用接入同一张任务板，统一派发、审核、记账。

「一统天下」让 DSH 当主控，通过通用 CDP 桥驱动已安装的 AI 桌面客户端当 bot（不反代、不破解、走官方客户端 UI）。

> **v0.13.0 起：本插件 bundle 已内置「一统天下（PTC）」Agent 预设。** 安装本插件后，在 DSH 新开会话选择「一统天下（PTC）」，16 个 `ttx_*` 工具随预设自动可用且只对本预设会话可见；不再需要另装 `@local/dsh-tongtianxia-preset` 或守卫，也不依赖左侧面板的全局开关。

## 功能一览

- **7 个现成bot适配器**：Marvis、WorkBuddy、Chatbox、豆包、AutoClaw（智谱）、TRAE CN、商汤小浣熊
- **通用 CDP 桥核**：`lib/bridge-core.js` 不含任何具体应用逻辑；接入新bot = 写一个适配器文件 + 注册表一行
- **左侧「一统天下」面板**：自动扫描本机安装的 AI 应用，卡片显示连接状态 / 模型 / 可用额度 / 今日已用 / 今日签到；一键「连接」「每日领积分」；「⚙ 自动领取设置」可开关并选每日时间
- **任务编排**：任务分级（T1/T2/T3）、审核硬门禁（2 个不同空闲bot、最多 2 轮、≥2 APPROVE 才通过）、审核 brief 哈希绑定、派发超时自动换人
- **额度感知调度**：免费优先；额度过期近的bot优先派重活；收费bot自动兜底（不拦截、不逐项授权）
- **持久化任务队列 `ttx_queue`**：按额度排序，`dispatch` 一条命令走完 plan →（需要时自动双审）→ ask → 超时换人
- **技能自动注入**：4 个内置 skill（worker-discipline / research-evidence / code-delivery / reviewer-verdict）
- **额度台账与能力矩阵**：记录每次派发的消耗；`ttx_probe` 真实探测各应用能力
- **启动自动连接**：插件每次启动自动扫描本机已安装 AI 应用，已连的跳过，未连的自动带调试端口拉起
- **每个 bot 一个连接开关（持久化）**：面板每张卡片一个开关，开=启动时自动连接并允许派发，关=立即断开（结束占用该 bot 调试端口的进程）且不再自动连接；状态存在 `workers.json` 的 `connect` 字段
- **防卡死守护（开关默认关闭）**：开启后若某bot连续忙碌超过阈值（默认 15 分钟），先软取消（停止按钮/Esc），无效则按调试端口 PID 重启客户端；设置保存在 `watchdog.json`，面板右上角「🛡 防卡死」可一键开关
- **每日领积分**：可选集成 [zaoba](https://github.com/BorisSun0424-boop/zaoba)（WorkBuddy、TRAE CN）；其它应用按钮会如实提示暂不支持

## 环境要求

- **Windows 10 / 11**（适配器用 Windows 安装路径与 PowerShell，CDP 驱动 Electron 客户端）
- **DSH Desktop**（本插件按 DSH `^0.3.0-rc.3` 开发，Node >= 22.4）
- **已安装并登录的 AI 桌面客户端**（装哪个用哪个，不必全装）：Marvis、WorkBuddy、Chatbox、豆包、AutoClaw2、TRAE CN、商汤小浣熊
- 可选：[zaoba](https://github.com/BorisSun0424-boop/zaoba)（每日自动签到）

## 安装（到另一台电脑）

1. **克隆仓库到本地任意目录**（路径建议不要有中文/空格问题，也可以直接下载 ZIP 解压）：

   ```powershell
   git clone https://github.com/yuedediqizhang/dsh-tongtianxia.git
   ```

2. **安装插件**：打开 DSH → 左侧「插件」→ 右上角「添加插件」→ 选择刚克隆的 `dsh-tongtianxia` 目录；或在有 `plugin_manager` 工具的会话中执行：

   ```js
   plugin_manager({ action: 'install_bundle', target: '<克隆后的绝对路径，如 C:/tools/dsh-tongtianxia>' })
   ```

   安装后确认该插件处于启用状态。本 bundle 同时声明「一统天下（PTC）」预设（`preset-tongtianxia`），新开会话选择它即可自动获得全部 `ttx_*` 工具，无需另装预设或开面板开关。

3. **刷新 DSH 页面（Ctrl+R）**，左侧栏出现「一统天下」条目，点进去就是面板。

4. **首次连接**：面板里会扫描出本机已安装的 AI 应用；如果显示「未连接」，把该卡片右下角的**连接开关**打开（或点「立即连接」）——插件会自动带调试端口启动客户端。开关状态会被记住：关掉的应用以后不会再被自动连接，也不会被派发任务。

   - 也可在插件目录运行 `pwsh scripts\start-workers.ps1` 一次性启动全部 7 个客户端（已运行的会跳过）。
   - 若某应用已打开但没有调试端口，脚本会跳过它；请**完全退出该应用**后重新运行脚本，或在面板点「连接」。

5. （可选）**每日领积分**：把 zaoba 克隆到插件同级目录（例如 `C:/tools/zaoba`），或设置环境变量 `DSH_ZAOBA_DIR` 指向它，然后重启 DSH。面板「自动领取设置」默认会启用 08:00 自动签到（没装 zaoba 时默认关闭并提示）。没有 zaoba 不影响其它任何功能。

## 面板怎么用

- 顶部渐变区：后台服务开关（控制自动领取、防卡死等宿主后台服务；`ttx_*` 工具由「一统天下（PTC）」预设自带、只在该预设会话自动可用，不受本开关影响）、「⚙ 自动领取设置」、「⟳ 刷新」
- 4 个统计卡：已安装 AI 应用 / 已连接 / 今日已用额度 / 每日自动领取时间
- 应用卡片：
  - 连接状态胶囊（已连接 / 忙碌中 / 未连接 / 开关已关）
  - **连接开关**（每张卡片独立、持久保存）：开=允许连接并参与派发，未运行会自动带调试端口启动；关=立即断开（结束占用该 bot 调试端口的进程），启动时不再自动连接，`ttx_*` 也会拒绝该 bot。开着但当前没连上时会多出「立即连接」按钮用于重试
  - 可用额度（官方/实测口径的每日额度）与今日已用（插件台账）
  - 今日签到状态（WorkBuddy / TRAE CN 来自 zaoba；其它为未接入提示）
  - 「每日领积分」按钮，结果就地反馈
- 「⚙ 自动领取设置」：开关 + 每日时间 + 上次自动执行记录，保存在 `<profile>/data/dsh-tongtianxia/autoclaim.json`
- 「🛡 防卡死：关/开」：一键切换防卡死守护（默认关），开启后连续忙碌超 15 分钟自动取消/重启；「防卡死守护」统计卡显示状态
- 面板每 15 秒自动刷新，也可手动刷新

## 默认端口与安装位置

| bot | 适配器 id | 调试端口 | 默认安装目录（Windows） |
|---|---|---|---|
| Marvis | `marvis` | 9333 | `C:/Program Files/Tencent/Marvis/Application` |
| WorkBuddy | `workbuddy` | 9440（环境变量 `WORKBUDDY_REMOTE_DEBUGGING_PORT`） | `%LOCALAPPDATA%/Programs/WorkBuddy` |
| Chatbox | `chatbox` | 9450 | `%LOCALAPPDATA%/Programs/Chatbox` |
| 豆包 | `doubao` | 9451 | `%LOCALAPPDATA%/Doubao/Application` |
| AutoClaw | `autoclaw` | 9452 | `%LOCALAPPDATA%/Programs/AutoClaw2` |
| TRAE CN | `trae` | 9453 | `%LOCALAPPDATA%/Programs/Trae CN` |
| 商汤小浣熊 | `raccoon` | 9454 | `C:/Program Files/@raccoonoffice-desktop` |

适配器通过 `lib/adapters/paths.js` 的 `LOCAL_APPDATA` 自动取当前用户目录，不含任何写死的用户名；Marvis 会在版本子目录里自动找 exe。

## 数据文件位置

`<DSH profile>/data/dsh-tongtianxia/`（Windows 默认 `%USERPROFILE%/.dsh/profiles/desktop/data/dsh-tongtianxia/`）：

- `state.json`：全局桥接开关
- `workers.json`：bot启用状态与端口
- `quota.json`：额度台账（今日已用统计来源）
- `capability-matrix.json`：能力探针结果
- `queue.json`：任务队列（`ttx_queue`）
- `autoclaim.json`：自动领取设置
- `watchdog.json`：防卡死守护设置（默认 `{"enabled":false,"stuckMs":900000}`）
- `runs/live/gates/<taskId>.json`：每个任务的审核门禁

## 工具列表（「一统天下（PTC）」预设自带 16 个 `ttx_*`，自动可用）

| 工具 | 作用 |
|---|---|
| `ttx_status` | 检查bot池健康（CDP 可达 / 界面就绪 / 忙碌 / 消息数） |
| `ttx_launch` | 确保bot客户端带调试端口启动 |
| `ttx_new_chat` | bot客户端新建对话 |
| `ttx_send` | 当前会话续发任务（必须带 taskId 并过门禁） |
| `ttx_ask` | 新开对话 + 发送 + 等待回复（必须带 taskId 并过门禁） |
| `ttx_read` | 只读读取bot当前会话消息 |
| `ttx_workers` | bot池总览（注册表 + 实时健康 + 模型/成本/额度） |
| `ttx_plan` | 任务分级、路由、生成 brief 并创建持久化门禁（按关键词自动注入 skill） |
| `ttx_review` | 双bot审核（2 个不同空闲bot，最多 2 轮，累计 ≥2 APPROVE 通过） |
| `ttx_gate` | 查看门禁状态与轮次 |
| `ttx_retry` | 派发超时/卡住时换下一个空闲bot重试（无 waitMs 参数，最长等待 24h；先校验门禁） |
| `ttx_queue` | 任务队列：`add` / `list` / `remove` / `dispatch`（自动 plan→review→ask→换人） |
| `ttx_quota` | 查看额度台账、剩余估计、今日领用 |
| `ttx_probe` | 对某bot做真实能力探针，写入能力矩阵 |
| `ttx_enable` / `ttx_disable` | 启用 / 停用某bot |

### 典型流程

```text
ttx_workers                        # 看池子与实时健康
ttx_plan({task, taskId})           # 分级 + 路由 + 建门禁
ttx_review({taskId, brief, task})  # T2 首次 / T3 必审：两个不同bot审核
ttx_ask({worker, taskId, text})    # 派发；超时无回复用 ttx_retry 换人
ttx_queue({action:'dispatch', id}) # 或：队列项一键自动走完整流程
```

## 本地验证

```powershell
cd <插件目录>
node test\run-all.mjs    # 全量单测（核心、门禁、换人、队列、技能注入、工具、UI API）
```

## 已知边界

- 选择器随客户端版本变化：`ttx_status` 报 `composer.found=false` 时更新 `lib/adapters/<id>.js` 的选择器。
- 实验过：图片能力以 Marvis 生成 SVG 最好；音频生成暂无可靠bot。
- 每日领积分当前只自动支持 WorkBuddy 与 TRAE CN（zaoba）；其它应用只提示。
- 可用额度来自官方/实测口径与台账，并非所有客户端都有实时余额接口，具体以客户端内显示为准。
- 「一统天下（PTC）」预设与作业手册已内置在本仓库的 `cordis.patch.yml` 与 `preset/` 目录：宿主插件行用 `role: host` 只做面板/后台；预设内的 `tool-ttx-agent` 用 `role: agent` 挂载同一插件并注册全部 16 个 `ttx_*`，因此工具只在本预设会话可见，不再需要守卫或全局开关。旧的外部 `@local/dsh-tongtianxia-preset` 仅保留为空壳以兼容旧 profile，可停用/卸载。
- 重载插件或更新代码后，需要刷新 DSH 页面（Ctrl+R）加载最新 `client.js`。

## 许可

MIT © 2026 yuedediqizhang
