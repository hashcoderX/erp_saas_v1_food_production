'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { adminApi, fmtDate, type AdminChatMessage, type ChatDetail, type ChatRow, type ChatStatus } from '@/lib/admin';
import { btnOutline, inputCls, Notice } from '@/components/admin/ui';
import Skeleton from '@/components/ui/Skeleton';

const LIST_EVERY = 10000;
const CHAT_EVERY = 4000;

export default function ChatsPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[70vh] rounded-2xl" />}>
      <Chats />
    </Suspense>
  );
}

/** Repeats fn every `ms` while the tab is visible; runs it at once when the inputs change. */
function usePoll(fn: () => Promise<void>, ms: number, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    let stop = false;
    let timer = 0;
    const run = async () => {
      if (document.visibilityState === 'visible') {
        try {
          await fn();
        } catch {
          /* shown by the caller */
        }
      }
      if (!stop) timer = window.setTimeout(run, ms);
    };
    void run();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [fn, ms, enabled]);
}

const ago = (iso: string | null) => {
  if (!iso) return '';
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return fmtDate(iso);
};

/** Website chats: visitors write from the chat box on the public website; the team answers here. */
function Chats() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const status = (params.get('status') === 'closed' ? 'closed' : 'open') as ChatStatus;
  const q = params.get('q') ?? '';
  const selected = Number(params.get('id')) || null;

  const [rows, setRows] = useState<ChatRow[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [listError, setListError] = useState('');
  const [search, setSearch] = useState(q);

  function go(next: { status?: ChatStatus; q?: string; id?: number | null }) {
    const merged = { status, q, id: selected, ...next };
    const qs = new URLSearchParams();
    if (merged.status === 'closed') qs.set('status', 'closed');
    if (merged.q) qs.set('q', merged.q);
    if (merged.id) qs.set('id', String(merged.id));
    router.replace(qs.size ? `${pathname}?${qs}` : pathname);
  }

  const loadList = useCallback(async () => {
    try {
      const r = await adminApi.chats({ status, q, per_page: '50' });
      setRows(r.rows);
      setCounts(r.meta.counts ?? {});
      setListError('');
    } catch (e) {
      setListError((e as Error).message);
    }
  }, [status, q]);
  usePoll(loadList, LIST_EVERY);

  function submit(e: FormEvent) {
    e.preventDefault();
    go({ q: search.trim() });
  }

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Chats</h1>
          <p className="mt-1 text-sm text-muted">Visitors write from the chat button on the website. If they have left when you reply, they get your reply by email.</p>
        </div>
      </div>

      <div className="grid h-[calc(100vh-13rem)] min-h-[480px] overflow-hidden rounded-2xl border border-line bg-white lg:grid-cols-[340px_1fr]">
        {/* The list */}
        <aside className={`flex min-h-0 flex-col border-line lg:border-r ${selected ? 'hidden lg:flex' : 'flex'}`}>
          <div className="grid gap-2 border-b border-line p-3">
            <div className="flex gap-1.5" role="group" aria-label="Show">
              {(['open', 'closed'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={status === s}
                  onClick={() => go({ status: s, id: null })}
                  className={`flex-1 rounded-full px-3 py-1.5 text-sm font-semibold transition ${status === s ? 'bg-ink text-white' : 'text-muted hover:bg-surface hover:text-ink'}`}
                >
                  {s === 'open' ? 'Open' : 'Closed'} <span className="opacity-70">{counts[s] ?? 0}</span>
                </button>
              ))}
            </div>
            <form onSubmit={submit} role="search">
              <label htmlFor="chat-q" className="sr-only">
                Search chats
              </label>
              <input id="chat-q" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or email" className={inputCls} />
            </form>
          </div>

          {listError && (
            <div className="p-3">
              <Notice tone="error">{listError}</Notice>
            </div>
          )}

          <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
            {!rows ? (
              [0, 1, 2, 3].map((i) => (
                <li key={i} className="p-3">
                  <Skeleton className="h-12" />
                </li>
              ))
            ) : rows.length === 0 ? (
              <li className="p-6 text-center text-sm text-muted">{q ? 'No chats match.' : status === 'open' ? 'No open chats. New ones appear here.' : 'No closed chats.'}</li>
            ) : (
              rows.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => go({ id: c.id })}
                    aria-current={selected === c.id ? 'true' : undefined}
                    className={`flex w-full gap-3 px-3 py-3 text-left transition ${selected === c.id ? 'bg-green-soft/60' : 'hover:bg-surface'}`}
                  >
                    <span aria-hidden="true" className="relative grid size-9 shrink-0 place-items-center rounded-full bg-surface text-sm font-bold text-ink">
                      {c.name.slice(0, 1).toUpperCase()}
                      {c.online && <span className="absolute -right-0.5 -bottom-0.5 size-3 rounded-full border-2 border-white bg-[#3ddc97]" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className={`truncate text-sm ${c.unread ? 'font-extrabold text-ink' : 'font-semibold text-ink'}`}>{c.name}</span>
                        <span className="ml-auto shrink-0 text-[11px] text-muted">{ago(c.last_message_at)}</span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-2">
                        <span className={`truncate text-xs ${c.unread ? 'text-ink' : 'text-muted'}`}>
                          {c.last_message ? `${c.last_message.from === 'team' ? 'You: ' : ''}${c.last_message.body}` : c.email}
                        </span>
                        {c.unread > 0 && (
                          <span className="ml-auto grid min-w-5 shrink-0 place-items-center rounded-full bg-gold px-1.5 text-[11px] font-extrabold text-ink">{c.unread}</span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
        </aside>

        {/* The conversation */}
        <section className={`min-h-0 flex-col ${selected ? 'flex' : 'hidden lg:flex'}`}>
          {selected ? (
            <Conversation
              key={selected}
              id={selected}
              onBack={() => go({ id: null })}
              onChange={(c) => {
                // Keep the list in step: read, status, online.
                setRows((list) => list?.map((r) => (r.id === c.id ? { ...r, unread: 0, status: c.status, online: c.online } : r)) ?? null);
              }}
              onStatus={() => void loadList()}
            />
          ) : (
            <div className="grid flex-1 place-items-center p-10 text-center text-sm text-muted">
              <div>
                <p className="text-base font-semibold text-ink">Choose a chat</p>
                <p className="mt-1">Pick a conversation on the left to read and reply.</p>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function Conversation({ id, onBack, onChange, onStatus }: { id: number; onBack: () => void; onChange: (c: ChatDetail) => void; onStatus: () => void }) {
  const [detail, setDetail] = useState<ChatDetail | null>(null);
  const [messages, setMessages] = useState<AdminChatMessage[]>([]);
  const [error, setError] = useState('');
  const [flash, setFlash] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const lastId = useRef(0);
  const end = useRef<HTMLDivElement>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  const add = useCallback((more: AdminChatMessage[]) => {
    if (!more.length) return;
    setMessages((list) => {
      const known = new Set(list.map((m) => m.id));
      const next = [...list, ...more.filter((m) => !known.has(m.id))];
      lastId.current = Math.max(lastId.current, ...next.map((m) => m.id));
      return next;
    });
  }, []);

  const load = useCallback(async () => {
    try {
      const { messages: more, ...d } = await adminApi.chat(id, lastId.current);
      setDetail(d);
      add(more);
      setError('');
      onChangeRef.current(d);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id, add]);
  usePoll(load, CHAT_EVERY);

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setBusy(true);
    setFlash('');
    try {
      const r = await adminApi.chatReply(id, text);
      add([r.message]);
      setDetail(r.conversation);
      onChangeRef.current(r.conversation);
      setDraft('');
      setFlash(r.notice === 'Sent.' ? '' : r.notice);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  }

  async function setStatus(next: ChatStatus) {
    setBusy(true);
    try {
      const r = await adminApi.chatStatus(id, next);
      setDetail(r.conversation);
      onChangeRef.current(r.conversation);
      setFlash(r.message);
      onStatus();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!detail) {
    return error ? (
      <div className="p-4">
        <Notice tone="error">{error}</Notice>
      </div>
    ) : (
      <div className="grid gap-3 p-4" aria-busy="true">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-16 w-2/3" />
        <Skeleton className="ml-auto h-16 w-1/2" />
      </div>
    );
  }

  return (
    <>
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-3">
        <button type="button" onClick={onBack} className="rounded-full px-2 py-1 text-sm font-semibold text-muted hover:text-ink lg:hidden">
          ← Chats
        </button>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-bold text-ink">
            {detail.name}
            <span className={`inline-flex items-center gap-1 text-xs font-medium ${detail.online ? 'text-green' : 'text-muted'}`}>
              <span aria-hidden="true" className={`size-2 rounded-full ${detail.online ? 'bg-[#3ddc97]' : 'bg-faint'}`} />
              {detail.online ? 'On the website now' : `Last seen ${ago(detail.visitor_seen_at)}`}
            </span>
          </p>
          <p className="truncate text-xs text-muted">
            <a href={`mailto:${detail.email}`} className="text-green hover:underline">
              {detail.email}
            </a>
            {detail.page && <> · started on {detail.page}</>}
            {detail.created_at && <> · {fmtDate(detail.created_at, true)}</>}
          </p>
        </div>
        {detail.status === 'open' ? (
          <button type="button" className={btnOutline} disabled={busy} onClick={() => setStatus('closed')}>
            Close chat
          </button>
        ) : (
          <button type="button" className={btnOutline} disabled={busy} onClick={() => setStatus('open')}>
            Reopen
          </button>
        )}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto bg-surface px-4 py-4" aria-live="polite">
        {messages.map((m, i) => {
          const team = m.from === 'team';
          const showName = messages[i - 1]?.from !== m.from || messages[i - 1]?.name !== m.name;
          return (
            <div key={m.id} className={`mb-2.5 flex flex-col ${team ? 'items-end' : 'items-start'}`}>
              {showName && <span className="mb-1 px-1 text-[11px] font-semibold text-muted">{team ? m.name : detail.name}</span>}
              <div
                className={`max-w-[75%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words whitespace-pre-line ${
                  team ? 'rounded-br-md bg-ink text-white' : 'rounded-bl-md border border-line bg-white text-ink'
                }`}
              >
                {m.body}
              </div>
              <span className="mt-0.5 px-1 text-[10px] text-faint">{fmtDate(m.at, true)}</span>
            </div>
          );
        })}
        {detail.status === 'closed' && <p className="mt-2 text-center text-xs text-muted">This chat is closed. It opens again if the visitor writes or you reply.</p>}
        <div ref={end} />
      </div>

      {(flash || error) && (
        <div className="border-t border-line p-3">
          <Notice tone={error ? 'error' : 'ok'}>{error || flash}</Notice>
        </div>
      )}

      <form onSubmit={send} className="flex items-end gap-2 border-t border-line p-3">
        <label htmlFor="reply" className="sr-only">
          Reply
        </label>
        <textarea
          id="reply"
          rows={2}
          value={draft}
          maxLength={2000}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={keyDown}
          placeholder={`Reply to ${detail.name.split(' ')[0]}… (Enter sends, Shift+Enter for a new line)`}
          className={`${inputCls} max-h-40 resize-none`}
        />
        <button
          type="submit"
          disabled={busy || !draft.trim()}
          className="inline-flex h-10 shrink-0 items-center rounded-full bg-gold px-5 text-sm font-bold text-ink transition hover:bg-gold-hover disabled:opacity-50"
        >
          {busy ? 'Sending…' : 'Send'}
        </button>
      </form>
    </>
  );
}
