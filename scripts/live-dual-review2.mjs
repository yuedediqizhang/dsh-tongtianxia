const defs = new Map();
const ctx = { tools: { register: (d) => { defs.set(d.name, d); return () => {}; } }, effect: () => () => {}, inject: () => {} };
const plugin = await import('../index.js');
plugin.apply(ctx, {});
const call = (name, args) => defs.get(name).execute(args);
const taskId = 'live-review-' + Date.now();
const brief = [
  '[Dispatch Brief]',
  'Level: T2 standard',
  'Worker: marvis',
  '[Final goal] 核实 2026 年 Windows 本地语音转文字（ASR）方案，输出可复现的对比报告。',
  '[Deliverables]',
  '- 绝对路径 D:/本机游戏/reports/asr-2026.md（UTF-8 Markdown）',
  '- 至少 5 个仍维护的方案；每个方案列出：名称、官网/仓库 URL、是否完全离线、中文识别证据来源、流式支持、模型体积、CPU/内存/GPU 要求、Windows 安装步骤、许可证/商用限制',
  '- 末尾给出按「隐私优先 / 低成本 / 实时性」三种场景的推荐及理由',
  '[Constraints] 只做资料调研与写这一个报告文件；不得安装软件、不得修改其它文件；所有关键结论必须附可打开的原始 URL；查不到的项写 UNKNOWN，禁止编造。',
  '[Self-check] 报告文件存在；表格行数≥5；每行有 URL；通读检查无空列（UNKNOWN 除外）；回报文件绝对路径、行数与来源数量。',
].join('\n');
const plan = await call('ttx_plan', { task: '调研 Windows 本地 ASR 方案并输出报告', taskId, goal: '输出 ASR 对比报告', deliverables: ['D:/本机游戏/reports/asr-2026.md'], constraints: '只读调研，不安装软件', firstDispatch: true });
console.log('PLAN', JSON.stringify({ taskId, level: plan.classification?.level, gate: plan.gate }));
const review = await call('ttx_review', { taskId, brief, task: '调研 Windows 本地 ASR 方案并输出报告', level: 'T2', waitMs: 240000 });
console.log('REVIEW_RESULT', JSON.stringify({ ok: review.ok, blocked: review.blocked, passed: review.passed, error: review.error, gate: review.gate, rounds: review.rounds }, null, 2));