'use client';

import { useMemo, useState, useEffect } from 'react';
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
};

type HelpTopic = {
  id: string;
  title: string;
  summary: string;
  mode: AssistantMode;
  prompt: string;
};

const helpTopics: HelpTopic[] = [
  {
    id: 'invoice-returns',
    title: 'Invoice Returns and Deductions',
    summary: 'Draft return handling steps with damaged marking and deductions.',
    mode: 'help',
    prompt: 'How do I handle invoice returns with damaged item deduction in BMS?',
  },
  {
    id: 'workflow-document',
    title: 'Document Making',
    summary: 'Generate SOP, memo, or user instruction documents.',
    mode: 'document',
    prompt: 'Create a one-page SOP for GRN verification and stock update workflow.',
  },
  {
    id: 'process-graph',
    title: 'Graph Previewing',
    summary: 'Generate a process flow graph (Mermaid) from your scenario.',
    mode: 'graph',
    prompt: 'Create a flowchart for invoice creation, return deduction, payment and closing.',
  },
  {
    id: 'detail-finder',
    title: 'Find Details',
    summary: 'Extract risks, missing checks, and key details from user questions.',
    mode: 'details',
    prompt: 'Find critical checks before confirming a vehicle load with batch-based items.',
  },
];

const modeLabel: Record<AssistantMode, string> = {
  help: 'Help',
  document: 'Document',
  graph: 'Graph',
  details: 'Detail Finder',
};

const parseGraphEdges = (mermaid: string): string[] => {
  const lines = mermaid
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const edges: string[] = [];

  for (const line of lines) {
    if (line.startsWith('flowchart') || line.startsWith('graph') || line.startsWith('%%')) continue;

    const matches = line.match(/([A-Za-z0-9_\-\[\]\(\)"' ]+)\s*[-=.]+>\s*([A-Za-z0-9_\-\[\]\(\)"' ]+)/g);
    if (!matches) continue;

    for (const part of matches) {
      const simple = part
        .replace(/\[.*?\]/g, '')
        .replace(/\(.*?\)/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (simple) edges.push(simple);
    }
  }

  return Array.from(new Set(edges)).slice(0, 12);
};

export default function DashboardAssistantPage() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<AssistantMode>('help');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [response, setResponse] = useState<AssistantPayload | null>(null);

  useEffect(() => {
    const storedToken = localStorage.getItem('token');
    if (!storedToken) {
      router.push('/');
      return;
    }
    setToken(storedToken);
  }, [router]);

  const graphEdges = useMemo(
    () => parseGraphEdges(response?.graph_mermaid || ''),
    [response?.graph_mermaid]
  );

  const submitQuery = async () => {
    const prompt = question.trim();
    if (!prompt || !token) return;

    try {
      setLoading(true);
      setError('');

      const result = await axios.post(
        '/api/assistant/query',
        { prompt, mode },
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      const data = result?.data?.data as AssistantPayload | undefined;
      if (!data) {
        setError('Assistant returned empty response.');
        return;
      }

      setResponse({
        answer: String(data.answer || ''),
        document: String(data.document || ''),
        graph_mermaid: String(data.graph_mermaid || ''),
        details: Array.isArray(data.details) ? data.details.map((x) => String(x)) : [],
        mode: (data.mode || mode) as AssistantMode,
      });
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Assistant request failed.');
    } finally {
      setLoading(false);
    }
  };

  const applyTopic = (topic: HelpTopic) => {
    setMode(topic.mode);
    setQuestion(topic.prompt);
  };

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const copyText = async (text: string, key = 'answer') => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 1600);
    } catch {
      // no-op
    }
  };

  const canSubmit = !loading && Boolean(question.trim()) && Boolean(token);

  // Restrained dark palette: solid surfaces, hairline borders, one accent (emerald) used only for state.
  const panel = 'rounded-xl border border-[#1f1f1f] bg-[#111111]';
  const textBtn =
    'rounded-md px-2 py-1 text-xs font-medium text-neutral-400 transition-colors hover:bg-white/5 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400';
  const enter = (delay: number) => ({ '--enter-delay': `${delay}ms` } as React.CSSProperties);

  return (
    <div className="min-h-screen bg-[#0a0a0a] px-4 py-6 text-neutral-100 [color-scheme:dark] selection:bg-emerald-400/25 sm:px-6 lg:px-8 lg:py-8">
      <div className="w-full">
        {/* Header */}
        <header className="page-enter flex flex-col gap-4 border-b border-[#1f1f1f] pb-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-neutral-100 p-2 sm:flex">
              <img src="/icons/modules/assistant.png" alt="" aria-hidden="true" className="h-full w-full object-contain" draggable={false} />
            </div>
            <div>
              <h1 className="flex flex-wrap items-baseline gap-x-2.5 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                <span>Work with</span>
                <span className={`${bitcount.className} saara-reveal text-3xl font-medium tracking-normal text-emerald-400 sm:text-4xl`}>
                  SaaraAI
                </span>
              </h1>
              <p className="mt-1.5 max-w-xl text-sm text-neutral-400">
                Live AI support for document making, graph previewing, and finding operational details.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => router.push('/dashboard')}
            className="inline-flex items-center gap-1.5 self-start rounded-md px-2 py-1.5 text-sm text-neutral-400 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 sm:self-auto"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" className="h-4 w-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
            </svg>
            Dashboard
          </button>
        </header>

        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_360px] 2xl:grid-cols-[minmax(0,1fr)_420px]">
          {/* Ask panel */}
          <section aria-labelledby="ask-heading" className={`page-enter ${panel} p-5 sm:p-6`} style={enter(80)}>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 id="ask-heading" className="text-base font-semibold text-white">Ask Assistant</h2>

              {/* Segmented control */}
              <div role="radiogroup" aria-label="Assistant mode" className="inline-flex rounded-lg border border-[#262626] bg-[#0a0a0a] p-0.5">
                {(Object.keys(modeLabel) as AssistantMode[]).map((entry) => {
                  const active = mode === entry;
                  return (
                    <button
                      key={entry}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setMode(entry)}
                      className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                        active ? 'bg-[#262626] text-white' : 'text-neutral-400 hover:text-neutral-200'
                      }`}
                    >
                      {modeLabel[entry]}
                    </button>
                  );
                })}
              </div>
            </div>

            <label htmlFor="assistant-question" className="sr-only">Your request</label>
            <textarea
              id="assistant-question"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && canSubmit) {
                  e.preventDefault();
                  submitQuery();
                }
              }}
              placeholder="Type your request..."
              rows={6}
              className="mt-4 w-full resize-y rounded-lg border border-[#262626] bg-[#0a0a0a] px-3.5 py-3 text-sm leading-relaxed text-neutral-100 placeholder:text-neutral-500 transition-colors focus:border-neutral-500 focus:outline-none"
            />

            <div className="mt-3 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-neutral-500">
                Use Document for SOPs and Graph for process maps.
                <span className="hidden sm:inline"> Press Ctrl + Enter to send.</span>
              </p>
              <button
                type="button"
                onClick={submitQuery}
                disabled={!canSubmit}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-medium text-black transition-colors hover:bg-neutral-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#111111] disabled:cursor-not-allowed disabled:bg-neutral-700 disabled:text-neutral-400"
              >
                {loading && (
                  <svg className="h-3.5 w-3.5 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
                    <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
                  </svg>
                )}
                {loading ? 'Thinking...' : 'Ask Assistant'}
              </button>
            </div>

            {error && (
              <p role="alert" className="mt-4 border-l-2 border-red-500 pl-3 text-sm text-red-400">
                {error}
              </p>
            )}

            <div aria-live="polite">
              {response && (
                <div className="mt-6 divide-y divide-[#1f1f1f] border-t border-[#1f1f1f]">
                  <div className="py-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-white">Answer</h3>
                      <button type="button" onClick={() => copyText(response.answer, 'answer')} className={textBtn}>
                        {copiedKey === 'answer' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-neutral-300">
                      {response.answer || 'No summary returned.'}
                    </p>
                  </div>

                  {response.document && (
                    <div className="py-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-white">Document draft</h3>
                        <button type="button" onClick={() => copyText(response.document, 'document')} className={textBtn}>
                          {copiedKey === 'document' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-[#0a0a0a] p-3.5 font-sans text-[13px] leading-relaxed text-neutral-300">
                        {response.document}
                      </pre>
                    </div>
                  )}

                  {response.graph_mermaid && (
                    <div className="py-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-white">Graph preview</h3>
                        <button type="button" onClick={() => copyText(response.graph_mermaid, 'graph')} className={textBtn}>
                          {copiedKey === 'graph' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <pre className="mt-2 overflow-x-auto rounded-lg bg-[#0a0a0a] p-3.5 font-mono text-xs text-neutral-300">
                        {response.graph_mermaid}
                      </pre>
                      {graphEdges.length > 0 && (
                        <ul className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1 text-xs text-neutral-400 sm:grid-cols-2">
                          {graphEdges.map((edge) => (
                            <li key={edge} className="truncate">{edge}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {response.details.length > 0 && (
                    <div className="py-4">
                      <h3 className="text-sm font-semibold text-white">Key details</h3>
                      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-neutral-300 marker:text-neutral-600">
                        {response.details.map((detail) => (
                          <li key={detail}>{detail}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Quick starter */}
          <section aria-labelledby="starter-heading" className={`page-enter ${panel} self-start`} style={enter(160)}>
            <div className="px-5 pb-3 pt-5">
              <h2 id="starter-heading" className="text-base font-semibold text-white">Quick Starter</h2>
              <p className="mt-1 text-sm text-neutral-500">Pick a scenario to fill in the prompt.</p>
            </div>
            <ul className="divide-y divide-[#1f1f1f] border-t border-[#1f1f1f]">
              {helpTopics.map((topic) => (
                <li key={topic.id}>
                  <button
                    type="button"
                    onClick={() => applyTopic(topic)}
                    className="group flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors hover:bg-white/[0.03] focus-visible:bg-white/[0.03] focus-visible:outline-none"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="text-sm font-medium text-neutral-100">{topic.title}</span>
                        <span className="shrink-0 text-xs text-neutral-500">{modeLabel[topic.mode]}</span>
                      </span>
                      <span className="mt-0.5 block text-[13px] leading-snug text-neutral-400">{topic.summary}</span>
                    </span>
                    <svg
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                      className="mt-0.5 h-4 w-4 shrink-0 text-neutral-600 transition-transform group-hover:translate-x-0.5 group-hover:text-neutral-300"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
