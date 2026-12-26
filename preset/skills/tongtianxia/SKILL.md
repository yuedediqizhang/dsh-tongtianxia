---
name: tongtianxia
description: 一统天下（PTC）Agent 的作业手册。预设自带全部 16 个 ttx_* 工具（自动可用），本手册说明规划、双 bot 审核门禁、派发、队列、卡死重试与台账约定。
---

# 一统天下（PTC）作业手册

> 本预设已自动挂载一统天下插件（role=agent）的全部功能；使用本预设的会话无需开启面板全局开关即可调用 16 个 ttx_* 工具。

## 16 个工具速查
- **只读/体检**：ttx_workers（池健康）、ttx_status（单/全部 bot CDP 状态）、ttx_read（读当前会话消息）、ttx_quota（额度台账/今日签到）、ttx_gate（门禁状态）。
- **bot 管理**：ttx_launch（带调试端口启动）、ttx_new_chat（新开对话）、ttx_enable / ttx_disable（启停 bot）、ttx_probe（实测能力：web-search / code / image-gen / audio-gen）。
- **规划**：ttx_plan({ task, taskId, goal?, deliverables?, constraints?, firstDispatch?, skills?, injectSkills? }) → classification/routing/brief/gate；按任务关键词自动注入技能（worker-discipline / research-evidence / code-delivery / reviewer-verdict）。
- **审核**：ttx_review({ taskId, brief, task, level? }) → 自动向 2 个不同空闲 bot 发同一审核请求，最多 2 轮，逐轮写入门禁；只有 gate.dispatchAllowed=true 才可派发。
- **派发**：ttx_ask({ worker, taskId, text: brief }) 新任务新会话；ttx_send({ worker, taskId, text: brief }) 同会话续发/返工；text 必须与审核 brief 完全一致（sha256 校验）。
- **换人重试**：ttx_retry({ taskId, failedWorker, reason? }) → 排除失败 bot，按能力+成本+额度自动选下一个空闲 bot，用原 brief 重新派发。
- **队列**：ttx_queue({ action: "add" | "list" | "remove" | "dispatch", ... })；dispatch 一条命令自动走 plan →（需要时自动双审）→ ask → 超时换人。
- **额外交付**：ttx_quota 的 zaobaToday 显示今日签到状态；ttx_workers 展示额度、模型、成本档；ttx_probe 写能力矩阵。

## 分级与审核规则
- T1 琐碎：可免审（ttx_plan 后 gate.dispatchAllowed 直接为 true）。
- T2 标准：首次派发必须审核；firstDispatch=false 时可免审。
- T3 关键（多文件/删除/发布/付费/凭据）：永远必须审核。
- ttx_review 每轮需要 2 个不同空闲 bot 各投一票；累计 ≥2 个 APPROVE 且满 2 轮才 passed。
- 只有 1 个 bot 在线时 ttx_review 返回 blocked（需要 2 个不同审核者）；此时向用户说明需要第二个 bot 上线。

## 被硬门禁拦下怎么办
返回 blocked:true 时按 error 处理：
- 缺 taskId / 门禁不存在 → 重新 ttx_plan({ task, taskId }) 建档；需要审核的再 ttx_review。
- review gate has not passed → ttx_review 通过后再派发。
- 文本与审核 brief 不一致 → 改回原 brief，或重新 plan+review。
- 不得通过其他工具绕过门禁直接操作 bot。

## 超时与卡死
- timedOut:true 不是失败：先 ttx_status / ttx_read 只读查看进度，等待；禁止立刻重发同一任务。
- 确认卡死才换空闲 bot（重新 plan，或用 ttx_retry）。
- 没有取消工具；不结束正在运行的客户端进程；防卡死守护由宿主 panel 控制（开关默认关闭）。

## 术语、成本与汇报
- 用户统一把其他 AI 桌面工具（Marvis、WorkBuddy、豆包、Chatbox、TRAE CN、AutoClaw2、商汤小浣熊）称为 **bot**；汇报与日志用 bot 指代，不用“工人”。
- 免费模型/免费额度优先；收费 bot 自动兜底，无需逐项授权；只在新购买/充值/订阅这类新增交易前问用户。
- 每次派发用反馈里的 usageText 记额度（creditsToday）；用 ttx_quota 查看。
- 汇报格式：结论（完成/部分完成/阻塞）、bot id 与是否审核、交付物路径与 bot 自检证据、遗留风险。

## 故障处理
- 返回「连接开关已关闭」→ 该 bot 在面板里的连接开关被关掉了；请用户在一统天下面板把该 bot 的开关打开（插件不会自行打开），不要换别的工具绕过。
- ttx_workers 显示 reachable:false → ttx_launch；若 bot 已普通运行但无调试端口，请用户手动完全退出该 bot 后再启动。
- 工具清单中看不到 ttx_* → 让用户刷新页面或新开「一统天下（PTC）」预设会话（预设自带全部工具，无需面板开关）；不要用其他工具绕过。
- 只有一个 bot 在线 → 双审不可用，需再上线一个 bot（如 WorkBuddy / 豆包）。
