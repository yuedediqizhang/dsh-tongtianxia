import { LOCAL_APPDATA } from './paths.js';
export const chatboxAdapter = Object.freeze({
  id: 'chatbox',
  name: 'Chatbox',
  bridge: 'cdp',
  pageMatcher: (page) => String(page.url || '').includes('Chatbox') || String(page.url || '').includes('chatbox') || String(page.title || '').includes('Chatbox'),
  selectors: Object.freeze({
    INPUT: 'textarea[data-testid="message-input"]',
    SEND: 'button[data-testid="message-send"]',
    STOP: 'button[data-testid="message-stop"], button[aria-label="停止"]',
    NEW_CHAT: '[data-testid="new-chat-button"]',
    USER_MSG: '.user-msg, [data-message-role="user"]',
    USER_BUBBLE: '[data-testid="message-content"]',
    AGENT_CARD: '.assistant-msg, [data-message-role="assistant"]',
    ANSWER: '[data-testid="message-content"]',
    ANSWER_FALLBACK: '.msg-content, .markdown',
  }),
  launch: Object.freeze({
    installRoot: LOCAL_APPDATA + '/Programs/Chatbox',
    flatExe: true,
    exeName: 'Chatbox.exe',
    processName: 'Chatbox.exe',
    args: ['--remote-debugging-port=9450'],
  }),
  capabilities: Object.freeze(['chat', 'code', 'web-search']),
  costTier: 0,
  modelPolicy: Object.freeze({ mode: 'free-first', current: 'GLM-5.4（Chatbox AI 基础档）', note: 'Chatbox AI 免费计划每天约 10000 tokens；高级档（GPT 6 Astra/Claude Fable/Gemini 4/Grok 4.7）需 Pro。' }),
  sessionPolicy: Object.freeze({ singleCurrentChat: true, concurrentDispatch: false, cancelSupported: true }),
});