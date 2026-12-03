'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import PageSkeleton from '@/app/components/PageSkeleton';
import { createApiClient } from '@/lib/apiClient';
import { MESSAGES_CHANGED_EVENT } from '@/lib/messages';

type Conversation = {
  id: number;
  type: 'direct' | 'group';
  title: string;
  members: { id: number; name: string }[];
  member_count: number;
  last_message: string;
  last_at: string;
  unread: number;
};
type Message = {
  id: number;
  kind: 'text' | 'system';
  body: string;
  deleted: boolean;
  edited: boolean;
  author: string | null;
  author_id: number | null;
  mine: boolean;
  at: string;
  can_edit: boolean;
};
type Participant = { id: number; name: string; role: string; last_read_message_id: number };
type Person = { id: number; name: string; role: string | null };

const errorText = (e: unknown, fallback: string) => {
  const d = (e as { response?: { data?: { message?: string; errors?: Record<string, string[]> } } })?.response?.data;
  return (d?.errors && Object.values(d.errors)[0]?.[0]) || d?.message || fallback;
};
const parse = (s: string) => new Date(s.includes('T') ? s : s.replace(' ', 'T'));
const time = (s: string) => parse(s).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayLabel = (s: string) => {
  const d = parse(s);
  const today = new Date();
  const y = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
};
const listTime = (s: string) => {
  const d = parse(s);
  return d.toDateString() === new Date().toDateString() ? time(s) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';

const btn = 'rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50';
const btnDark = 'rounded-md bg-stone-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50';
const input = 'w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 focus:border-stone-500 focus:outline-none focus:ring-2 focus:ring-stone-200';

function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-900/50 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" className="flex max-h-[85vh] w-full max-w-lg flex-col rounded-lg bg-white" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-stone-200 px-5 py-3">
          <h2 className="text-base font-semibold text-stone-900">{title}</h2>
          <button type="button" onClick={onClose} className="rounded px-2 py-1 text-sm text-stone-500 hover:bg-stone-100">Close</button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-stone-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

/** Search people and pick one or more. */
function PeoplePicker({ api, selected, onChange, exclude = [] }: { api: ReturnType<typeof createApiClient>; selected: Person[]; onChange: (p: Person[]) => void; exclude?: number[] }) {
  const [search, setSearch] = useState('');
  const [people, setPeople] = useState<Person[]>([]);
  useEffect(() => {
    const t = setTimeout(() => {
      api.get('/messages/users', { params: { search } }).then((r) => setPeople(r.data.data)).catch(() => setPeople([]));
    }, 250);
    return () => clearTimeout(t);
  }, [api, search]);
  const isSel = (id: number) => selected.some((p) => p.id === id);

  return (
    <div>
      {selected.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {selected.map((p) => (
            <button key={p.id} type="button" onClick={() => onChange(selected.filter((x) => x.id !== p.id))} className="rounded-full bg-stone-900 px-2.5 py-1 text-xs text-white">
              {p.name} ×
            </button>
          ))}
        </div>
      )}
      <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, email or job" className={input} autoFocus />
      <ul className="mt-2 max-h-64 divide-y divide-stone-100 overflow-y-auto rounded-md border border-stone-200">
        {people.filter((p) => !exclude.includes(p.id)).map((p) => (
          <li key={p.id}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2 hover:bg-stone-50">
              <input type="checkbox" checked={isSel(p.id)} onChange={() => onChange(isSel(p.id) ? selected.filter((x) => x.id !== p.id) : [...selected, p])} />
              <span className="min-w-0">
                <span className="block truncate text-sm text-stone-900">{p.name}</span>
                {p.role && <span className="block truncate text-xs text-stone-500">{p.role}</span>}
              </span>
            </label>
          </li>
        ))}
        {people.length === 0 && <li className="px-3 py-4 text-center text-sm text-stone-500">No one found.</li>}
      </ul>
    </div>
  );
}

function Messages() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const openId = Number(params.get('c') || 0) || null;

  const [token] = useState(() => (typeof window === 'undefined' ? '' : localStorage.getItem('token') || ''));
  const api = useMemo(() => createApiClient(token), [token]);
  const [list, setList] = useState<Conversation[] | null>(null);
  const [filter, setFilter] = useState('');
  const [thread, setThread] = useState<{ conversation: Conversation; messages: Message[]; participants: Participant[]; hasMore: boolean; serverTime: string; me: number } | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [composing, setComposing] = useState(false);
  const [newPeople, setNewPeople] = useState<Person[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [showInfo, setShowInfo] = useState(false);
  const [adding, setAdding] = useState<Person[]>([]);
  const [editing, setEditing] = useState<Message | null>(null);
  const [editText, setEditText] = useState('');
  const scroller = useRef<HTMLDivElement | null>(null);
  const atBottom = useRef(true);
  const threadRef = useRef(thread);
  useEffect(() => {
    threadRef.current = thread;
  }, [thread]);

  useEffect(() => {
    if (!token) router.push('/');
  }, [token, router]);

  const open = (id: number | null) => router.replace(id ? `${pathname}?c=${id}` : pathname, { scroll: false });
  const ping = () => window.dispatchEvent(new Event(MESSAGES_CHANGED_EVENT));

  const loadList = useCallback(async () => {
    if (!token) return;
    try {
      const r = await api.get('/messages/conversations');
      setList(r.data.data);
    } catch (e) {
      setError(errorText(e, 'Messages could not be loaded.'));
    }
  }, [api, token]);

  useEffect(() => {
    loadList();
    const id = setInterval(loadList, 15000);
    return () => clearInterval(id);
  }, [loadList]);

  const markRead = useCallback(
    async (convId: number, messageId: number) => {
      if (document.visibilityState !== 'visible') return;
      try {
        await api.post(`/messages/conversations/${convId}/read`, { message_id: messageId });
        setList((l) => l?.map((c) => (c.id === convId ? { ...c, unread: 0 } : c)) ?? l);
        ping();
      } catch {
        /* read marks are best-effort */
      }
    },
    [api]
  );

  // Open a conversation: load the latest messages.
  useEffect(() => {
    if (!openId || !token) {
      setThread(null);
      return;
    }
    let live = true;
    setThread(null);
    api
      .get(`/messages/conversations/${openId}`)
      .then((r) => {
        if (!live) return;
        const d = r.data.data;
        setThread({ conversation: d.conversation, messages: d.messages, participants: d.participants, hasMore: d.has_more, serverTime: d.server_time, me: d.me });
        atBottom.current = true;
        const last = d.messages[d.messages.length - 1];
        if (last) markRead(openId, last.id);
      })
      .catch((e) => live && setError(errorText(e, 'This conversation could not be opened.')));
    return () => {
      live = false;
    };
  }, [api, openId, token, markRead]);

  // While it is open, fetch new messages (and edits) every few seconds.
  useEffect(() => {
    if (!openId) return;
    const id = setInterval(async () => {
      const t = threadRef.current;
      if (!t || t.conversation.id !== openId) return;
      const lastId = t.messages.length ? t.messages[t.messages.length - 1].id : 0;
      try {
        const r = await api.get(`/messages/conversations/${openId}`, { params: { after_id: lastId || undefined, changed_since: t.serverTime } });
        const d = r.data.data;
        const changed: Message[] = d.changed || [];
        const fresh: Message[] = lastId ? d.messages : [];
        if (!fresh.length && !changed.length && JSON.stringify(d.participants) === JSON.stringify(t.participants)) {
          setThread((cur) => (cur ? { ...cur, serverTime: d.server_time } : cur));
          return;
        }
        setThread((cur) => {
          if (!cur) return cur;
          const byId = new Map(changed.map((m) => [m.id, m]));
          const merged = cur.messages.map((m) => byId.get(m.id) ?? m);
          const known = new Set(merged.map((m) => m.id));
          return { ...cur, messages: [...merged, ...fresh.filter((m) => !known.has(m.id))], participants: d.participants, conversation: d.conversation, serverTime: d.server_time };
        });
        if (fresh.length) markRead(openId, fresh[fresh.length - 1].id);
      } catch {
        /* try again next time */
      }
    }, 5000);
    return () => clearInterval(id);
  }, [api, openId, markRead]);

  // Keep the newest message in view unless the reader has scrolled up.
  useEffect(() => {
    const el = scroller.current;
    if (el && atBottom.current) el.scrollTop = el.scrollHeight;
  }, [thread?.messages.length]);

  const loadOlder = async () => {
    if (!thread || !thread.messages.length) return;
    const el = scroller.current;
    const before = el ? el.scrollHeight : 0;
    try {
      const r = await api.get(`/messages/conversations/${thread.conversation.id}`, { params: { before_id: thread.messages[0].id } });
      const d = r.data.data;
      atBottom.current = false;
      setThread((cur) => (cur ? { ...cur, messages: [...d.messages, ...cur.messages], hasMore: d.has_more } : cur));
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - before;
      });
    } catch (e) {
      setError(errorText(e, 'Older messages could not be loaded.'));
    }
  };

  const send = async () => {
    const body = draft.trim();
    if (!body || !thread || sending) return;
    try {
      setSending(true);
      const r = await api.post(`/messages/conversations/${thread.conversation.id}`, { body });
      atBottom.current = true;
      setThread((cur) => (cur ? { ...cur, messages: [...cur.messages, r.data.data] } : cur));
      setDraft('');
      loadList();
    } catch (e) {
      setError(errorText(e, 'The message was not sent.'));
    } finally {
      setSending(false);
    }
  };

  const start = async () => {
    if (!newPeople.length) return;
    try {
      const r = await api.post('/messages/conversations', { user_ids: newPeople.map((p) => p.id), title: newPeople.length > 1 ? newTitle || null : null, body: newBody.trim() || null });
      setComposing(false);
      setNewPeople([]);
      setNewTitle('');
      setNewBody('');
      await loadList();
      open(r.data.data.id);
    } catch (e) {
      setError(errorText(e, 'The conversation could not be started.'));
    }
  };

  const refreshThread = async () => {
    if (!thread) return;
    const r = await api.get(`/messages/conversations/${thread.conversation.id}`);
    const d = r.data.data;
    setThread({ conversation: d.conversation, messages: d.messages, participants: d.participants, hasMore: d.has_more, serverTime: d.server_time, me: d.me });
    loadList();
  };

  const groupAction = async (fn: () => Promise<unknown>, after?: () => void) => {
    try {
      await fn();
      after?.();
      await refreshThread();
    } catch (e) {
      setError(errorText(e, 'That did not work.'));
    }
  };

  if (!token) return <PageSkeleton />;

  const shown = (list || []).filter((c) => !filter.trim() || c.title.toLowerCase().includes(filter.trim().toLowerCase()) || c.members.some((m) => m.name.toLowerCase().includes(filter.trim().toLowerCase())));
  const me = thread?.me;
  const iAmOwner = thread?.participants.some((p) => p.role === 'owner' && p.id === me);
  const lastMine = thread ? [...thread.messages].reverse().find((m) => m.mine && m.kind === 'text') : undefined;
  const seenBy = lastMine && thread ? thread.participants.filter((p) => p.id !== me && p.last_read_message_id >= lastMine.id) : [];

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col bg-stone-50 text-stone-900">
      <div className="flex shrink-0 items-end justify-between gap-3 border-b border-stone-200 bg-white px-4 py-5 sm:px-6 lg:px-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Messages</h1>
          <p className="mt-1 text-sm text-stone-500">Talk to colleagues inside the system. Messages stay with the business records.</p>
        </div>
        <button type="button" onClick={() => setComposing(true)} className={btnDark}>New message</button>
      </div>

      {error && (
        <p className="mx-4 mt-3 flex items-center justify-between rounded-md border border-rose-200 bg-rose-50 px-4 py-2 text-sm text-rose-800 sm:mx-6 lg:mx-8">
          {error}
          <button type="button" onClick={() => setError('')} className="text-xs underline">Dismiss</button>
        </p>
      )}

      <div className="flex min-h-0 flex-1 gap-0 p-4 sm:px-6 lg:px-8">
        <div className="flex min-h-0 w-full overflow-hidden rounded-lg border border-stone-200 bg-white">
          {/* Conversation list */}
          <aside className={`flex min-h-0 w-full flex-col border-r border-stone-200 md:w-80 md:shrink-0 ${openId ? 'hidden md:flex' : 'flex'}`}>
            <div className="border-b border-stone-200 p-3">
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search conversations" className={input} />
            </div>
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {list === null ? (
                <li className="p-4 text-sm text-stone-500">Loading…</li>
              ) : shown.length === 0 ? (
                <li className="p-6 text-center text-sm text-stone-500">
                  {list.length ? 'No conversation matches.' : 'No messages yet.'}
                  {!list.length && (
                    <button type="button" onClick={() => setComposing(true)} className="mt-2 block w-full text-sm font-medium text-stone-800 underline">Start one</button>
                  )}
                </li>
              ) : (
                shown.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => open(c.id)} className={`flex w-full items-start gap-3 border-b border-stone-100 px-3 py-3 text-left hover:bg-stone-50 ${openId === c.id ? 'bg-stone-100' : ''}`}>
                      <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${c.type === 'group' ? 'bg-stone-200 text-stone-700' : 'bg-stone-800 text-white'}`}>
                        {c.type === 'group' ? c.member_count : initials(c.title)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={`truncate text-sm ${c.unread ? 'font-semibold text-stone-900' : 'text-stone-800'}`}>{c.title}</span>
                          <span className="shrink-0 text-[11px] text-stone-400">{listTime(c.last_at)}</span>
                        </span>
                        <span className="flex items-center justify-between gap-2">
                          <span className={`truncate text-xs ${c.unread ? 'text-stone-800' : 'text-stone-500'}`}>{c.last_message}</span>
                          {c.unread > 0 && <span className="shrink-0 rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold leading-4 text-stone-900">{c.unread}</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </aside>

          {/* Thread */}
          <section className={`min-h-0 flex-1 flex-col ${openId ? 'flex' : 'hidden md:flex'}`}>
            {!openId ? (
              <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-stone-500">Choose a conversation, or start a new message.</div>
            ) : !thread ? (
              <div className="flex flex-1 items-center justify-center text-sm text-stone-500">Opening…</div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3 border-b border-stone-200 px-4 py-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <button type="button" onClick={() => open(null)} className="rounded px-2 py-1 text-sm text-stone-600 hover:bg-stone-100 md:hidden">Back</button>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-stone-900">{thread.conversation.title}</p>
                      <p className="truncate text-xs text-stone-500">
                        {thread.conversation.type === 'group' ? thread.participants.map((p) => p.name.split(' ')[0]).join(', ') : 'Direct message'}
                      </p>
                    </div>
                  </div>
                  {thread.conversation.type === 'group' && (
                    <button type="button" onClick={() => setShowInfo(true)} className={btn}>Group</button>
                  )}
                </div>

                <div
                  ref={scroller}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
                  }}
                  className="min-h-0 flex-1 space-y-1 overflow-y-auto bg-stone-50 px-4 py-4"
                >
                  {thread.hasMore && (
                    <div className="pb-2 text-center">
                      <button type="button" onClick={loadOlder} className="text-xs text-stone-500 underline hover:text-stone-800">Show earlier messages</button>
                    </div>
                  )}
                  {thread.messages.length === 0 && <p className="py-8 text-center text-sm text-stone-500">No messages yet. Say hello.</p>}
                  {thread.messages.map((m, i) => {
                    const prev = thread.messages[i - 1];
                    const newDay = !prev || parse(prev.at).toDateString() !== parse(m.at).toDateString();
                    const sameAuthor = prev && prev.author_id === m.author_id && prev.kind === 'text' && !newDay && parse(m.at).getTime() - parse(prev.at).getTime() < 5 * 60000;
                    return (
                      <div key={m.id}>
                        {newDay && <p className="py-3 text-center text-xs text-stone-400">{dayLabel(m.at)}</p>}
                        {m.kind === 'system' ? (
                          <p className="py-1 text-center text-xs text-stone-500">{m.body} · {time(m.at)}</p>
                        ) : (
                          <div className={`group flex ${m.mine ? 'justify-end' : 'justify-start'} ${sameAuthor ? '' : 'pt-2'}`}>
                            <div className="max-w-[78%]">
                              {!m.mine && !sameAuthor && thread.conversation.type === 'group' && <p className="mb-0.5 px-1 text-xs text-stone-500">{m.author}</p>}
                              <div className={`whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm ${m.deleted ? 'border border-dashed border-stone-300 bg-transparent italic text-stone-400' : m.mine ? 'bg-stone-900 text-white' : 'border border-stone-200 bg-white text-stone-900'}`}>
                                {m.deleted ? 'This message was deleted' : m.body}
                              </div>
                              <p className={`mt-0.5 flex gap-2 px-1 text-[11px] text-stone-400 ${m.mine ? 'justify-end' : ''}`}>
                                <span>{time(m.at)}{m.edited && !m.deleted ? ' · edited' : ''}</span>
                                {m.mine && !m.deleted && (
                                  <span className="hidden gap-2 group-hover:flex">
                                    {m.can_edit && (
                                      <button type="button" onClick={() => { setEditing(m); setEditText(m.body); }} className="underline hover:text-stone-700">Edit</button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => window.confirm('Delete this message for everyone?') && groupAction(() => api.delete(`/messages/${m.id}`))}
                                      className="underline hover:text-rose-700"
                                    >
                                      Delete
                                    </button>
                                  </span>
                                )}
                              </p>
                              {lastMine?.id === m.id && seenBy.length > 0 && (
                                <p className="px-1 text-right text-[11px] text-stone-400">
                                  {thread.conversation.type === 'direct' ? 'Seen' : `Seen by ${seenBy.map((p) => p.name.split(' ')[0]).join(', ')}`}
                                </p>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    send();
                  }}
                  className="flex items-end gap-2 border-t border-stone-200 bg-white p-3"
                >
                  <textarea
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        send();
                      }
                    }}
                    rows={Math.min(5, Math.max(1, draft.split('\n').length))}
                    maxLength={4000}
                    placeholder="Write a message. Enter sends, Shift+Enter for a new line."
                    className={`${input} resize-none`}
                  />
                  <button type="submit" disabled={sending || !draft.trim()} className={`${btnDark} h-10 px-4`}>
                    {sending ? 'Sending…' : 'Send'}
                  </button>
                </form>
              </>
            )}
          </section>
        </div>
      </div>

      {composing && (
        <Modal
          title="New message"
          onClose={() => setComposing(false)}
          footer={
            <>
              <button type="button" onClick={() => setComposing(false)} className={btn}>Cancel</button>
              <button type="button" onClick={start} disabled={!newPeople.length} className={btnDark}>{newPeople.length > 1 ? 'Create group' : 'Start conversation'}</button>
            </>
          }
        >
          <p className="mb-2 text-sm text-stone-600">Choose one person for a direct message, or several for a group.</p>
          <PeoplePicker api={api} selected={newPeople} onChange={setNewPeople} />
          {newPeople.length > 1 && (
            <label className="mt-3 block">
              <span className="mb-1 block text-xs text-stone-500">Group name (optional)</span>
              <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="e.g. Route 5 team" maxLength={120} className={input} />
            </label>
          )}
          <label className="mt-3 block">
            <span className="mb-1 block text-xs text-stone-500">First message (optional)</span>
            <textarea value={newBody} onChange={(e) => setNewBody(e.target.value)} rows={3} maxLength={4000} className={input} />
          </label>
        </Modal>
      )}

      {showInfo && thread && (
        <Modal title={thread.conversation.title} onClose={() => { setShowInfo(false); setAdding([]); }}>
          <div className="space-y-5">
            <div>
              <p className="mb-1 text-xs text-stone-500">Group name</p>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const title = String(new FormData(e.currentTarget).get('title') || '').trim();
                  if (title) groupAction(() => api.put(`/messages/conversations/${thread.conversation.id}`, { title }));
                }}
              >
                <input name="title" defaultValue={thread.conversation.title} maxLength={120} className={input} />
                <button type="submit" className={btn}>Rename</button>
              </form>
            </div>
            <div>
              <p className="mb-1 text-xs text-stone-500">{thread.participants.length} members</p>
              <ul className="divide-y divide-stone-100 rounded-md border border-stone-200">
                {thread.participants.map((p) => (
                  <li key={p.id} className="flex items-center justify-between px-3 py-2 text-sm">
                    <span>
                      {p.name}
                      {p.role === 'owner' && <span className="ml-2 text-xs text-stone-400">started the group</span>}
                    </span>
                    {iAmOwner && p.id !== me && (
                      <button type="button" onClick={() => groupAction(() => api.delete(`/messages/conversations/${thread.conversation.id}/people/${p.id}`))} className="text-xs text-stone-500 underline hover:text-rose-700">
                        Remove
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p className="mb-1 text-xs text-stone-500">Add people</p>
              <PeoplePicker api={api} selected={adding} onChange={setAdding} exclude={thread.participants.map((p) => p.id)} />
              <button
                type="button"
                disabled={!adding.length}
                onClick={() => groupAction(() => api.post(`/messages/conversations/${thread.conversation.id}/people`, { user_ids: adding.map((p) => p.id) }), () => setAdding([]))}
                className={`${btnDark} mt-2`}
              >
                Add {adding.length || ''} to the group
              </button>
            </div>
            <div className="border-t border-stone-200 pt-4">
              <button
                type="button"
                onClick={() =>
                  window.confirm('Leave this group? You will stop receiving its messages.') &&
                  me &&
                  groupAction(() => api.delete(`/messages/conversations/${thread.conversation.id}/people/${me}`), () => {
                    setShowInfo(false);
                    open(null);
                  })
                }
                className="text-sm text-rose-700 underline"
              >
                Leave group
              </button>
            </div>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal
          title="Edit message"
          onClose={() => setEditing(null)}
          footer={
            <>
              <button type="button" onClick={() => setEditing(null)} className={btn}>Cancel</button>
              <button
                type="button"
                disabled={!editText.trim()}
                onClick={() => groupAction(() => api.put(`/messages/${editing.id}`, { body: editText }), () => setEditing(null))}
                className={btnDark}
              >
                Save
              </button>
            </>
          }
        >
          <textarea value={editText} onChange={(e) => setEditText(e.target.value)} rows={4} maxLength={4000} className={input} autoFocus />
          <p className="mt-1 text-xs text-stone-500">Messages can be edited for 15 minutes after sending. Others see that it was edited.</p>
        </Modal>
      )}
    </div>
  );
}

export default function MessagesPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Messages />
    </Suspense>
  );
}
