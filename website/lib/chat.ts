/**
 * Website chat (visitor side). Visitors chat with the Ceylon ERP team, who reply from Admin › Chats.
 *   POST /api/platform/chat/start      name, email, first message → secret chat token
 *   GET  /api/platform/chat?after=ID   new messages (X-Chat-Token header)
 *   POST /api/platform/chat/messages   send a message (X-Chat-Token header)
 * The token stays in this browser (localStorage), so the chat is still there when the visitor comes back.
 */
import { PLATFORM_API } from '@/lib/platform';

export type ChatMessage = { id: number; from: 'visitor' | 'team'; name: string; body: string; at: string };
export type ChatConversation = { id: number; name: string; email: string; status: 'open' | 'closed'; unread: number };
export type ChatSaved = { token: string; name: string };

const KEY = 'ceylon_chat';

export class ChatError extends Error {
  constructor(
    message: string,
    public status = 0,
    public fields: Record<string, string> = {}
  ) {
    super(message);
  }
}

export function savedChat(): ChatSaved | null {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as ChatSaved) : null;
    return v?.token ? v : null;
  } catch {
    return null;
  }
}

export function saveChat(chat: ChatSaved | null) {
  try {
    if (chat) localStorage.setItem(KEY, JSON.stringify(chat));
    else localStorage.removeItem(KEY);
  } catch {
    /* private mode: the chat lasts for this visit only */
  }
}

async function call<T>(path: string, init: { method?: string; body?: unknown; token?: string } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${PLATFORM_API}/api/platform/${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(init.token ? { 'X-Chat-Token': init.token } : {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new ChatError('We could not reach Ceylon ERP. Check your internet connection.');
  }
  let body: { success?: boolean; message?: string; data?: T; errors?: Record<string, string[]> } = {};
  try {
    body = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok || body.success === false) {
    const fields: Record<string, string> = {};
    for (const [k, v] of Object.entries(body.errors ?? {})) fields[k] = v[0];
    throw new ChatError(body.message ?? (res.status === 429 ? 'Too many messages. Please wait a moment.' : 'Something went wrong. Please try again.'), res.status, fields);
  }
  return body.data as T;
}

export const chatApi = {
  start: (form: { name: string; email: string; message: string; page: string; fax: string }) =>
    call<{ token: string; conversation: ChatConversation; messages: ChatMessage[] }>('chat/start', { method: 'POST', body: form }),
  poll: (token: string, after: number, open: boolean) =>
    call<{ conversation: ChatConversation; messages: ChatMessage[] }>(`chat?after=${after}${open ? '&open=1' : ''}`, { token }),
  send: (token: string, body: string) => call<{ conversation: ChatConversation; message: ChatMessage }>('chat/messages', { method: 'POST', body: { body }, token }),
};

/** "14:05", or "3 Dec, 14:05" for older days. */
export function chatTime(iso: string): string {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Event other parts of the website use to open the chat box, optionally with a message typed in. */
export const OPEN_CHAT = 'ceylon-open-chat';

export function openChat(message = '') {
  window.dispatchEvent(new CustomEvent<{ message: string }>(OPEN_CHAT, { detail: { message } }));
}
