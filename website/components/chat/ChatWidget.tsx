'use client';

import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent } from 'react';
import { chatApi, ChatError, chatTime, OPEN_CHAT, saveChat, type ChatConversation, type ChatMessage, type ChatSaved } from '@/lib/chat';
import { site } from '@/lib/site';

const OPEN_EVERY = 4000; // check for replies while the chat is open
const CLOSED_EVERY = 20000; // and now and then while it is closed, for the badge
const CHANGED = 'ceylon-chat-changed';

// The saved chat lives in localStorage; read it the React way so the server render and the browser agree.
const subscribe = (fn: () => void) => {
  window.addEventListener('storage', fn);
  window.addEventListener(CHANGED, fn);
  return () => {
    window.removeEventListener('storage', fn);
    window.removeEventListener(CHANGED, fn);
  };
};
const readSaved = () => {
  try {
    return localStorage.getItem('ceylon_chat');
  } catch {
    return null;
  }
};
function store(chat: ChatSaved | null) {
  saveChat(chat);
  window.dispatchEvent(new Event(CHANGED));
}

const field = 'w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-ink outline-none transition focus:border-green focus:ring-2 focus:ring-green-soft';

/** Chat box on every page of the public website: visitors talk to the Ceylon ERP team (Admin › Chats). */
export default function ChatWidget() {
  const pathname = usePathname();
  const raw = useSyncExternalStore(subscribe, readSaved, () => null);
  const saved = useMemo<ChatSaved | null>(() => {
    try {
      const v = raw ? (JSON.parse(raw) as ChatSaved) : null;
      return v?.token ? v : null;
    } catch {
      return null;
    }
  }, [raw]);

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversation, setConversation] = useState<ChatConversation | null>(null);
  const [form, setForm] = useState({ name: '', email: '', message: '', fax: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const lastId = useRef(0);
  const listEnd = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);

  const token = saved?.token ?? null;
  const unread = conversation?.unread ?? 0;

  const add = useCallback((more: ChatMessage[]) => {
    if (!more.length) return;
    setMessages((list) => {
      const known = new Set(list.map((m) => m.id));
      const next = [...list, ...more.filter((m) => !known.has(m.id))];
      lastId.current = Math.max(lastId.current, ...next.map((m) => m.id));
      return next;
    });
  }, []);

  // Look for new messages: often while the chat is open, now and then while closed; never while the tab is hidden.
  useEffect(() => {
    if (!token) return;
    let stop = false;
    let timer = 0;
    const check = async () => {
      if (document.visibilityState === 'visible') {
        try {
          const r = await chatApi.poll(token, lastId.current, open);
          if (stop) return;
          setConversation(r.conversation);
          add(r.messages);
        } catch (e) {
          if (stop) return;
          if (e instanceof ChatError && e.status === 404) {
            // The chat no longer exists: start over.
            store(null);
            setMessages([]);
            setConversation(null);
            lastId.current = 0;
            setNotice('That chat has ended. Send us a new message below.');
            return;
          }
        }
      }
      if (!stop) timer = window.setTimeout(check, open ? OPEN_EVERY : CLOSED_EVERY);
    };
    void check();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [token, open, add]);

  // Keep the newest message in view.
  useEffect(() => {
    if (open) listEnd.current?.scrollIntoView({ block: 'end' });
  }, [open, messages.length]);

  // Other parts of the website can open the chat with a message typed in (openChat in lib/chat.ts).
  // The message goes into the start form, or into the reply box when a chat is already running.
  useEffect(() => {
    const onOpen = (e: Event) => {
      const message = (e as CustomEvent<{ message?: string }>).detail?.message ?? '';
      if (message) {
        setForm((f) => (f.message.trim() ? f : { ...f, message }));
        setDraft((d) => (d.trim() ? d : message));
      }
      setOpen(true);
    };
    window.addEventListener(OPEN_CHAT, onOpen);
    return () => window.removeEventListener(OPEN_CHAT, onOpen);
  }, []);

  // Esc closes the chat and puts focus back on the button.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        launcher.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    panel.current?.querySelector<HTMLElement>('input, textarea')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [open, token]);

  async function start(e: FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    if (form.name.trim().length < 2) found.name = 'Please enter your name.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) found.email = 'Please enter a valid email, so we can reply.';
    if (!form.message.trim()) found.message = 'Please write your question.';
    setErrors(found);
    if (Object.keys(found).length) return;

    setBusy(true);
    setNotice('');
    try {
      const r = await chatApi.start({ name: form.name.trim(), email: form.email.trim(), message: form.message.trim(), page: pathname, fax: form.fax });
      lastId.current = 0;
      setMessages([]);
      add(r.messages);
      setConversation(r.conversation);
      store({ token: r.token, name: r.conversation.name });
      setForm((f) => ({ ...f, message: '' }));
    } catch (err) {
      const ce = err instanceof ChatError ? err : new ChatError('Something went wrong. Please try again.');
      setErrors(ce.fields);
      setNotice(ce.message);
    } finally {
      setBusy(false);
    }
  }

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || !token || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const r = await chatApi.send(token, text);
      add([r.message]);
      setConversation(r.conversation);
      setDraft('');
    } catch (err) {
      setNotice(err instanceof ChatError ? err.message : 'Your message was not sent. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends, Shift+Enter starts a new line.
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  function newChat() {
    store(null);
    setMessages([]);
    setConversation(null);
    lastId.current = 0;
    setNotice('');
  }

  const closed = conversation?.status === 'closed';

  return (
    <>
      {open && (
        <div
          ref={panel}
          id="website-chat"
          role="dialog"
          aria-label="Chat with Ceylon ERP"
          className="chat-panel fixed inset-x-3 top-20 bottom-24 z-[60] flex flex-col overflow-hidden rounded-3xl border border-line bg-white shadow-[0_30px_80px_-30px_rgba(23,23,23,0.45)] sm:inset-x-auto sm:top-auto sm:right-6 sm:h-[min(580px,calc(100vh-9rem))] sm:w-[390px]"
        >
          <header className="flex items-start gap-3 bg-ink px-5 py-4 text-white">
            <span aria-hidden="true" className="relative mt-0.5 size-10 shrink-0">
              <Image src="/assets/logo-icon.png" alt="" width={128} height={128} className="size-10 rounded-xl" />
              <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-ink bg-[#3ddc97]" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-bold">Chat with {site.name}</p>
              <p className="text-xs text-white/70">Ask us anything. We usually reply within a few hours.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                launcher.current?.focus();
              }}
              className="grid size-8 place-items-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"
              aria-label="Close chat"
            >
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </header>

          <div className="flex-1 overflow-y-auto bg-surface px-4 py-4" aria-live="polite">
            <Bubble from="team" name={`${site.name} team`}>
              Hi{saved?.name ? ` ${saved.name.split(' ')[0]}` : ''}! How can we help? Ask about features, pricing or setting up your business.
            </Bubble>

            {messages.map((m, i) => (
              <Bubble key={m.id} from={m.from} name={m.from === 'team' && messages[i - 1]?.from !== 'team' ? `${m.name} · ${site.name}` : undefined} at={m.at}>
                {m.body}
              </Bubble>
            ))}

            {token && messages.length > 0 && messages[messages.length - 1].from === 'visitor' && !closed && (
              <p className="mt-1 text-center text-xs text-muted">Thanks! We have your message. If you leave, we will reply by email.</p>
            )}
            {closed && (
              <p className="mt-2 rounded-xl bg-white px-3 py-2 text-center text-xs text-muted">
                This chat was closed. Write below to open it again, or{' '}
                <button type="button" onClick={newChat} className="font-semibold text-green underline">
                  start a new chat
                </button>
                .
              </p>
            )}
            <div ref={listEnd} />
          </div>

          {notice && (
            <p role="alert" className="border-t border-line bg-[#fdf1ee] px-4 py-2 text-xs text-[#9a3412]">
              {notice}
            </p>
          )}

          {token ? (
            <form onSubmit={send} className="flex items-end gap-2 border-t border-line bg-white p-3">
              <label htmlFor="chat-draft" className="sr-only">
                Your message
              </label>
              <textarea
                id="chat-draft"
                rows={1}
                value={draft}
                maxLength={2000}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={keyDown}
                placeholder="Write a message…"
                className={`${field} max-h-32 min-h-[44px] resize-none`}
              />
              <button
                type="submit"
                disabled={busy || !draft.trim()}
                aria-label="Send"
                className="grid size-11 shrink-0 place-items-center rounded-full bg-gold text-ink transition hover:bg-gold-hover disabled:opacity-40"
              >
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12h13M13 6l6 6-6 6" />
                </svg>
              </button>
            </form>
          ) : (
            <form onSubmit={start} noValidate className="grid gap-2.5 border-t border-line bg-white p-4">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="chat-name" className="sr-only">
                    Your name
                  </label>
                  <input
                    id="chat-name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Your name"
                    autoComplete="name"
                    maxLength={100}
                    aria-invalid={errors.name ? true : undefined}
                    className={field}
                  />
                  {errors.name && <p className="mt-1 text-xs text-[#b42318]">{errors.name}</p>}
                </div>
                <div>
                  <label htmlFor="chat-email" className="sr-only">
                    Your email
                  </label>
                  <input
                    id="chat-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="Email"
                    autoComplete="email"
                    maxLength={150}
                    aria-invalid={errors.email ? true : undefined}
                    className={field}
                  />
                  {errors.email && <p className="mt-1 text-xs text-[#b42318]">{errors.email}</p>}
                </div>
              </div>
              <label htmlFor="chat-message" className="sr-only">
                Your question
              </label>
              <textarea
                id="chat-message"
                rows={3}
                value={form.message}
                maxLength={2000}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
                placeholder="How can we help?"
                aria-invalid={errors.message ? true : undefined}
                className={`${field} resize-none`}
              />
              {errors.message && <p className="-mt-1 text-xs text-[#b42318]">{errors.message}</p>}
              {/* Hidden from people and screen readers; only bots fill it in. */}
              <input tabIndex={-1} aria-hidden="true" autoComplete="off" value={form.fax} onChange={(e) => setForm({ ...form, fax: e.target.value })} className="absolute -left-[9999px] h-0 w-0" />
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center gap-2 rounded-full bg-gold px-5 py-2.5 text-sm font-bold text-ink transition hover:bg-gold-hover disabled:cursor-wait disabled:opacity-70"
              >
                {busy ? 'Starting…' : 'Start chat'}
              </button>
              <p className="text-center text-[11px] text-muted">
                Prefer to talk?{' '}
                <a href={site.phoneHref} className="font-semibold text-ink underline decoration-gold decoration-2 underline-offset-2">
                  Call {site.phone}
                </a>
              </p>
            </form>
          )}
        </div>
      )}

      <button
        ref={launcher}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="website-chat"
        aria-label={open ? 'Close chat' : unread ? `Open chat, ${unread} new ${unread === 1 ? 'reply' : 'replies'}` : 'Chat with us'}
        className="chat-launcher fixed right-4 bottom-4 z-[60] grid size-14 place-items-center rounded-full bg-ink text-white ring-1 ring-white/25 shadow-[0_14px_30px_-10px_rgba(23,23,23,0.55)] transition hover:-translate-y-0.5 hover:bg-[#2f3331] sm:right-6 sm:bottom-6"
      >
        {open ? (
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
            <path d="M8.5 12h.01M12 12h.01M15.5 12h.01" />
          </svg>
        )}
        {!open && unread > 0 && (
          <span className="chat-badge absolute -top-1 -right-1 grid min-w-6 place-items-center rounded-full border-2 border-white bg-gold px-1 text-xs font-extrabold text-ink">{unread}</span>
        )}
      </button>
    </>
  );
}

function Bubble({ from, name, at, children }: { from: 'visitor' | 'team'; name?: string; at?: string; children: React.ReactNode }) {
  const mine = from === 'visitor';
  return (
    <div className={`mb-2.5 flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
      {name && <span className="mb-1 px-1 text-[11px] font-semibold text-muted">{name}</span>}
      <div
        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words whitespace-pre-line ${
          mine ? 'rounded-br-md bg-ink text-white' : 'rounded-bl-md border border-line bg-white text-ink'
        }`}
      >
        {children}
      </div>
      {at && <span className="mt-0.5 px-1 text-[10px] text-faint">{chatTime(at)}</span>}
    </div>
  );
}
