/**
 * Marvis (Tencent desktop AI client) adapter — the first worker of 一统天下.
 *
 * Selectors verified against Marvis 1.60.3800.108 on Windows (2026-12-23):
 *   composer : .tiptap.ProseMirror (inside [dt-eid="chat_input_editor"])
 *   send     : button.semi-aiChatInput-footer-action-send
 *   new chat : [dt-eid="sidebar_new_chat_btn"]
 *   user     : [dt-eid="xiaobao_user_message_content"]
 *   answer   : [dt-eid="xiaobao_agent_card"] .semi-markdownRender
 *
 * The UI is a remote web client whose hashed class names may change between
 * releases. If ttx_status reports composer.found=false, update this file.
 */
export const marvisAdapter = Object.freeze({
  id: 'marvis',
  name: 'Marvis',
  bridge: 'cdp',
  pageMatcher: (page) =>
    String(page.url || '').includes('marvis-client') || String(page.title || '') === 'Marvis',
  selectors: Object.freeze({
    INPUT: '.tiptap.ProseMirror',
    SEND: 'button.semi-aiChatInput-footer-action-send',
    STOP: 'button.semi-aiChatInput-footer-action-stop',
    NEW_CHAT: '[dt-eid="sidebar_new_chat_btn"]',
    USER_MSG: '[dt-eid="xiaobao_user_message_content"]',
    USER_BUBBLE: '.semi-ai-chat-dialogue-content',
    AGENT_CARD: '[dt-eid="xiaobao_agent_card"]',
    ANSWER: '.semi-markdownRender',
    ANSWER_FALLBACK: '.agent-card-content',
  }),
  launch: Object.freeze({
    installRoot: 'C:/Program Files/Tencent/Marvis/Application',
    exeName: 'Marvis.exe',
    processName: 'Marvis.exe',
    portArg: (port) => `--remote-debugging-port=${port}`,
  }),
  capabilities: Object.freeze(['web-search', 'file-ops', 'code', 'desktop-ui']),
  costTier: 0,
  modelPolicy: Object.freeze({
    mode: 'free-only',
    current: '省心组合（仅 Hy4.1 flash / DeepSeek V4.1 flash）',
    freeModels: Object.freeze(['Hy4.1 flash', 'DeepSeek V4.1 Flash']),
    note: '免费账号可用模型；Claude/GPT 等付费模型对免费账号返回无效模型 id，不要配置自定义付费模型。',
  }),
  quota: Object.freeze({ source: 'unknown', daily: null, expiryPolicy: 'unknown' }),
  sessionPolicy: Object.freeze({ singleCurrentChat: true, concurrentDispatch: false, cancelSupported: false }),
});