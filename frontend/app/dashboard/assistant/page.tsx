'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from '@/lib/http';
import { Bitcount_Single } from 'next/font/google';

// Display face for the SaaraAI wordmark. Self-hosted by next/font (works offline); body stays DM Sans.
const bitcount = Bitcount_Single({ subsets: ['latin'], weight: 'variable', display: 'swap' });

type AssistantMode = 'help' | 'document' | 'graph' | 'details';

type AssistantPayload = {
  answer: string;
  document: string;
  graph_mermaid: string;
  details: string[];
  mode: AssistantMode;
  /** The ERP records the assistant read for this answer (lookup names). */
  lookups?: string[];
};

const lookupLabel: Record<string, string> = {
  find_employees: 'Employees',
  attendance: 'Attendance',
  leaves: 'Leaves',
  payroll: 'Payroll',
  stock_items: 'Stock',
  suppliers: 'Suppliers',
  purchase_orders: 'Purchase orders',
  goods_received: 'GRNs',
  outlet_sales: 'Outlet sales',
  distribution: 'Distribution',
  production: 'Production',
  cash_and_bank: 'Cash & bank',
  assets_and_liabilities: 'Assets & liabilities',
};

type ChatMessage =
  | { id: string; role: 'user'; text: string; mode: AssistantMode }
  | { id: string; role: 'assistant'; reply: AssistantPayload; note?: string }
  | { id: string; role: 'error'; text: string; retry: { text: string; mode: AssistantMode } };

type Starter = { title: string; summary: string; mode: AssistantMode; prompt: string };

const starters: Starter[] = [
  {
    title: "Who's not in today?",
    summary: 'Checks live attendance and lists who is missing.',
    mode: 'help',
    prompt: 'Who has not marked attendance today?',
  },
  {
    title: 'Write an SOP',
    summary: 'A one-page procedure your team can follow.',
    mode: 'document',
    prompt: 'Create a one-page SOP for GRN verification and stock update.',
  },
  {
    title: 'Map a process',
    summary: 'A flowchart of how the work moves.',
    mode: 'graph',
    prompt: 'Create a flowchart for invoice creation, return deduction, payment and closing.',
  },
  {
    title: 'Find the key checks',
    summary: 'Risks and checks before you act.',
    mode: 'details',
    prompt: 'What should be checked before confirming a vehicle load with batch-based items?',
  },
];

const modeLabel: Record<AssistantMode, string> = {
  help: 'Help',
  document: 'Document',
  graph: 'Graph',
  details: 'Detail finder',
};

const modeHint: Record<AssistantMode, string> = {
  help: 'Ask about your records, or how to do something in the ERP',
  document: 'Describe the document you need',
  graph: 'Describe the process to map',
  details: 'Describe the situation to check',
};

/** The chat is kept for this browser tab only, so it survives a reload but not closing the tab. */
const STORE_KEY = 'saara-chat-v1';
const MAX_SENT_TURNS = 30;

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** What Claude said in a turn, as plain text, so a follow-up question has the context. */
const replyAsText = (r: AssistantPayload) =>
  [
    r.answer,
    r.document && `Document:\n${r.document}`,
    r.graph_mermaid && `Flowchart (Mermaid):\n${r.graph_mermaid}`,
    r.details.length > 0 && r.details.map((d) => `- ${d}`).join('\n'),
  ]
    .filter(Boolean)
    .join('\n\n');

const parseGraphEdges = (mermaid: string): string[] => {
  const edges: string[] = [];
  for (const raw of mermaid.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('flowchart') || line.startsWith('graph') || line.startsWith('%%')) continue;
    const matches = line.match(/([A-Za-z0-9_\-\[\]\(\)"' ]+)\s*[-=.]+>\s*([A-Za-z0-9_\-\[\]\(\)"' ]+)/g);
    for (const part of matches ?? []) {
      const simple = part.replace(/\[.*?\]/g, '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
      if (simple) edges.push(simple);
    }
  }
  return Array.from(new Set(edges)).slice(0, 12);
};

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          window.setTimeout(() => setCopied(false), 1600);
        } catch {
          // clipboard blocked: nothing to do
        }
      }}
      className="rounded-md px-2 py-1 text-xs font-medium text-neutral-500 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

function AssistantBubble({ reply, note }: { reply: AssistantPayload; note?: string }) {
  const edges = reply.graph_mermaid ? parseGraphEdges(reply.graph_mermaid) : [];
  return (
    <div className="min-w-0 flex-1">
      <div className="space-y-3 text-sm leading-relaxed text-neutral-200">
        {reply.lookups && reply.lookups.length > 0 && (
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-neutral-500">
            <span>Checked your records:</span>
            {reply.lookups.map((l) => (
              <span key={l} className="rounded-full border border-[#262626] bg-[#161616] px-2 py-0.5 text-neutral-400">
                {lookupLabel[l] ?? l}
              </span>
            ))}
          </p>
        )}
        {reply.answer && <p className="whitespace-pre-wrap">{reply.answer}</p>}

        {reply.document && (
          <div className="overflow-hidden rounded-lg border border-[#262626]">
            <div className="flex items-center justify-between border-b border-[#262626] bg-[#161616] px-3 py-1.5">
              <span className="text-xs font-medium text-neutral-400">Document draft</span>
              <CopyButton text={reply.document} />
            </div>
            <pre className="max-h-[28rem] overflow-y-auto whitespace-pre-wrap bg-[#0d0d0d] p-3.5 font-sans text-[13px] leading-relaxed text-neutral-300">
              {reply.document}
            </pre>
          </div>
        )}

        {reply.graph_mermaid && (
          <div className="overflow-hidden rounded-lg border border-[#262626]">
            <div className="flex items-center justify-between border-b border-[#262626] bg-[#161616] px-3 py-1.5">
              <span className="text-xs font-medium text-neutral-400">Flowchart (Mermaid)</span>
              <CopyButton text={reply.graph_mermaid} />
            </div>
            <pre className="overflow-x-auto bg-[#0d0d0d] p-3.5 font-mono text-xs text-neutral-300">{reply.graph_mermaid}</pre>
            {edges.length > 0 && (
              <ul className="grid grid-cols-1 gap-x-6 gap-y-1 border-t border-[#262626] px-3.5 py-2.5 text-xs text-neutral-400 sm:grid-cols-2">
                {edges.map((edge) => (
                  <li key={edge} className="truncate">
                    {edge}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {reply.details.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-neutral-300 marker:text-neutral-600">
            {reply.details.map((detail, i) => (
              <li key={i}>{detail}</li>
            ))}
          </ul>
        )}

        {note && <p className="border-l-2 border-amber-500 pl-3 text-xs text-amber-400">{note}</p>}
      </div>
      <div className="mt-1 -ml-2">
        <CopyButton text={replyAsText(reply)} />
      </div>
    </div>
  );
}

function Avatar() {
  return (
    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-100 p-1" aria-hidden="true">
      <img src="/icons/modules/assistant.png" alt="" className="h-full w-full object-contain" draggable={false} />
    </div>
  );
}

export default function DashboardAssistantPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState<AssistantMode>('help');
  const [sending, setSending] = useState(false);
  const [restored, setRestored] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    setToken(storedToken);
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) || '[]');
      if (Array.isArray(saved)) setMessages(saved as ChatMessage[]);
    } catch {
      // a damaged saved chat is simply dropped
    }
    setRestored(true);
  }, [router]);

  useEffect(() => {
    if (!restored) return;
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(messages.slice(-60)));
    } catch {
      // storage full or blocked: the chat still works, it just isn't kept
    }
  }, [messages, restored]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, sending]);

  // The box grows with what is typed, up to a limit.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [draft]);

  const send = async (text: string, sendMode: AssistantMode, base: ChatMessage[] = messages) => {
    const prompt = text.trim();
    if (!prompt || !token || sending) return;

    // Earlier turns go with the question so Claude can follow the conversation; failed turns are left out.
    const history = base
      .flatMap((m): { role: 'user' | 'assistant'; content: string }[] =>
        m.role === 'user'
          ? [{ role: 'user', content: m.text }]
          : m.role === 'assistant'
            ? [{ role: 'assistant', content: replyAsText(m.reply) }]
            : []
      )
      .slice(-MAX_SENT_TURNS);

    const userMessage: ChatMessage = { id: newId(), role: 'user', text: prompt, mode: sendMode };
    setMessages([...base, userMessage]);
    setDraft('');
    setSending(true);

    try {
      const result = await axios.post(
        '/api/assistant/query',
        { prompt, mode: sendMode, history },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const data = result?.data?.data as AssistantPayload | undefined;
      if (!data) throw new Error('empty');
      const reply: AssistantPayload = {
        answer: String(data.answer || ''),
        document: String(data.document || ''),
        graph_mermaid: String(data.graph_mermaid || ''),
        details: Array.isArray(data.details) ? data.details.map((x) => String(x)) : [],
        mode: (data.mode || sendMode) as AssistantMode,
      };
      const note = typeof result?.data?.note === 'string' ? result.data.note : undefined;
      setMessages((prev) => [...prev, { id: newId(), role: 'assistant', reply, note }]);
    } catch (err: unknown) {
      const e = err as { response?: { status?: number; data?: { message?: string } } };
      const textOut =
        e.response?.status === 429
          ? 'You have asked a lot in a short time. Wait a minute and try again.'
          : e.response?.data?.message || 'The assistant did not answer. Try again.';
      setMessages((prev) => [...prev, { id: newId(), role: 'error', text: textOut, retry: { text: prompt, mode: sendMode } }]);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  const retry = (failed: ChatMessage & { role: 'error' }) => {
    // Drop the failed question and its error, then ask again.
    const index = messages.findIndex((m) => m.id === failed.id);
    const base = messages.slice(0, Math.max(0, index - 1));
    send(failed.retry.text, failed.retry.mode, base);
  };

  const newChat = () => {
    setMessages([]);
    setDraft('');
    inputRef.current?.focus();
  };

  const canSend = !sending && Boolean(draft.trim()) && Boolean(token);
  const empty = messages.length === 0;

  return (
    <div className="flex h-[calc(100dvh-3.5rem-1px)] min-h-[520px] flex-col bg-[#0a0a0a] text-neutral-100 [color-scheme:dark] selection:bg-emerald-400/25">
      {/* Header */}
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-[#1f1f1f] px-4 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            className="rounded-md p-1.5 text-neutral-400 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
            aria-label="Back to dashboard"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="h-4 w-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
          </button>
          <h1 className="flex items-baseline gap-2 text-lg font-semibold tracking-tight text-white">
            <span className={`${bitcount.className} text-2xl font-medium tracking-normal text-emerald-400`}>SaaraAI</span>
            <span className="hidden text-sm font-normal text-neutral-500 sm:inline">your ERP assistant</span>
          </h1>
        </div>
        {!empty && (
          <button
            type="button"
            onClick={newChat}
            disabled={sending}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#262626] px-3 py-1.5 text-xs font-medium text-neutral-300 transition-colors hover:bg-white/5 hover:text-white disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="h-3.5 w-3.5">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
            </svg>
            New chat
          </button>
        )}
      </header>

      {/* Conversation */}
      <div className="flex-1 overflow-y-auto" aria-live="polite">
        <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
          {empty ? (
            <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-xl bg-neutral-100 p-2">
                <img src="/icons/modules/assistant.png" alt="" aria-hidden="true" className="h-full w-full object-contain" draggable={false} />
              </div>
              <h2 className="text-xl font-semibold text-white">How can I help today?</h2>
              <p className="mt-1.5 max-w-md text-sm text-neutral-400">
                Ask about purchasing, stock, production, outlets, HR or accounts. I can also draft documents and map processes.
              </p>
              <div className="mt-8 grid w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                {starters.map((s) => (
                  <button
                    key={s.title}
                    type="button"
                    onClick={() => {
                      setMode(s.mode);
                      send(s.prompt, s.mode);
                    }}
                    className="rounded-xl border border-[#1f1f1f] bg-[#111111] px-4 py-3 text-left transition-colors hover:border-[#333] hover:bg-[#161616] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                  >
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-neutral-100">{s.title}</span>
                      <span className="shrink-0 text-[11px] text-neutral-500">{modeLabel[s.mode]}</span>
                    </span>
                    <span className="mt-0.5 block text-[13px] text-neutral-400">{s.summary}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <ol className="space-y-6">
              {messages.map((m) => (
                <li key={m.id}>
                  {m.role === 'user' ? (
                    <div className="flex flex-col items-end">
                      <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-[#262626] px-4 py-2.5 text-sm leading-relaxed text-neutral-100">
                        {m.text}
                      </div>
                      {m.mode !== 'help' && <span className="mt-1 text-[11px] text-neutral-500">{modeLabel[m.mode]}</span>}
                    </div>
                  ) : m.role === 'assistant' ? (
                    <div className="flex gap-3">
                      <Avatar />
                      <AssistantBubble reply={m.reply} note={m.note} />
                    </div>
                  ) : (
                    <div className="flex gap-3">
                      <Avatar />
                      <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/5 px-3 py-2 text-sm text-red-300">
                        <span>{m.text}</span>
                        <button
                          type="button"
                          onClick={() => retry(m)}
                          disabled={sending}
                          className="rounded-md border border-red-400/40 px-2 py-0.5 text-xs font-medium text-red-200 hover:bg-red-500/10 disabled:opacity-50"
                        >
                          Try again
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
              {sending && (
                <li className="flex items-center gap-3" aria-label="SaaraAI is typing">
                  <Avatar />
                  <span className="inline-flex gap-1">
                    {[0, 150, 300].map((d) => (
                      <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-neutral-500" style={{ animationDelay: `${d}ms` }} />
                    ))}
                  </span>
                </li>
              )}
            </ol>
          )}
          <div ref={endRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="shrink-0 border-t border-[#1f1f1f] bg-[#0a0a0a] px-4 pb-4 pt-3 sm:px-6">
        <form
          className="mx-auto w-full max-w-3xl"
          onSubmit={(e) => {
            e.preventDefault();
            if (canSend) send(draft, mode);
          }}
        >
          <div className="rounded-2xl border border-[#262626] bg-[#111111] transition-colors focus-within:border-neutral-500">
            <label htmlFor="assistant-input" className="sr-only">
              Message SaaraAI
            </label>
            <textarea
              id="assistant-input"
              ref={inputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (canSend) send(draft, mode);
                }
              }}
              rows={1}
              maxLength={5000}
              placeholder={`${modeHint[mode]}…`}
              className="block max-h-[220px] w-full resize-none bg-transparent px-4 pb-1 pt-3 text-sm leading-relaxed text-neutral-100 placeholder:text-neutral-500 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2 px-2 pb-2">
              <div role="radiogroup" aria-label="Kind of answer" className="flex flex-wrap gap-1">
                {(Object.keys(modeLabel) as AssistantMode[]).map((entry) => (
                  <button
                    key={entry}
                    type="button"
                    role="radio"
                    aria-checked={mode === entry}
                    onClick={() => setMode(entry)}
                    className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                      mode === entry ? 'bg-[#262626] text-white' : 'text-neutral-500 hover:text-neutral-200'
                    }`}
                  >
                    {modeLabel[entry]}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={!canSend}
                aria-label="Send"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white text-black transition-colors hover:bg-neutral-200 disabled:bg-neutral-700 disabled:text-neutral-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
              >
                {sending ? (
                  <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
                    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true" className="h-4 w-4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 19V5M5 12l7-7 7 7" />
                  </svg>
                )}
              </button>
            </div>
          </div>
          <p className="mt-2 text-center text-[11px] text-neutral-600">
            Enter to send · Shift + Enter for a new line · SaaraAI can make mistakes, so check important steps.
          </p>
        </form>
      </div>
    </div>
  );
}
