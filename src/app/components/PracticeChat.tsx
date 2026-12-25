import { useState } from 'react';
import { Bot, Send, RotateCcw, ShieldCheck, AlertTriangle } from 'lucide-react';
import {
  detectSensitiveData,
  maskFindings,
  restorePlaceholders,
  type MaskEntry,
} from '../../engine';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  restored?: boolean;
}

interface PracticeChatProps {
  maskMap: ReadonlyMap<string, MaskEntry>;
  onUpdateMaskMap: (nextMap: Map<string, MaskEntry>) => void;
  draftFromGuard?: string;
}

function buildDeterministicMockReply(maskedPrompt: string): string {
  const placeholders = maskedPrompt.match(/\[[A-Z_]+_\d+\]/g) ?? [];
  const unique = Array.from(new Set(placeholders));

  if (unique.length === 0) {
    return `Practice AI (mock): Received your clean message ("${maskedPrompt.slice(0, 80)}${maskedPrompt.length > 80 ? '…' : ''}"). Here is a template reply you can verify without sending secrets upstream.`;
  }

  return [
    'Practice AI (mock): Thanks! I never saw your real secrets—only safe placeholders.',
    `Here is your draft email/config using ${unique.join(', ')}:`,
    '',
    `Hello team — please verify access for ${unique[0]} and update credential ${unique[1] ?? unique[0]} in your vault. Reply to ${unique[0]} once rotated.`,
  ].join('\n');
}

export function PracticeChat({
  maskMap,
  onUpdateMaskMap,
  draftFromGuard,
}: PracticeChatProps) {
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Practice Chat (local mock AI): Paste a message with fake secrets or click "Send masked draft" to watch placeholders flow through and restore locally.',
    },
  ]);
  const [pendingWarning, setPendingWarning] = useState<string | null>(null);

  const sendMessage = (rawText: string, autoMask: boolean) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;

    const findings = detectSensitiveData(trimmed);
    let textToSend = trimmed;

    if (findings.length > 0 && !autoMask) {
      setPendingWarning(
        `Detected ${findings.length} unmasked sensitive item(s) (${findings
          .map((f) => f.placeholder)
          .slice(0, 3)
          .join(', ')}). Mask before sending?`,
      );
      return;
    }

    if (findings.length > 0 && autoMask) {
      const { result, map } = maskFindings(trimmed, findings, maskMap);
      textToSend = result.maskedText;
      onUpdateMaskMap(map);
    }

    setPendingWarning(null);
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: textToSend,
    };
    const botMsg: ChatMessage = {
      id: `a_${Date.now() + 1}`,
      role: 'assistant',
      text: buildDeterministicMockReply(textToSend),
    };
    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInput('');
  };

  const handleRestoreMessage = (id: string) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== id || m.restored) return m;
        const { restoredText, restoredCount } = restorePlaceholders(m.text, maskMap);
        if (restoredCount === 0) return m;
        return { ...m, text: restoredText, restored: true };
      }),
    );
  };

  return (
    <section
      aria-label="Practice AI Chat"
      className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Bot className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold text-white">
            Practice Chat <span className="text-xs font-normal text-slate-400">(Local Mock AI — zero network calls)</span>
          </h3>
        </div>
        {draftFromGuard && (
          <button
            type="button"
            onClick={() => sendMessage(draftFromGuard, true)}
            className="text-xs px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 cursor-pointer"
          >
            Send guarded draft
          </button>
        )}
      </div>

      <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
        {messages.map((m) => {
          const hasPlaceholders = /\[[A-Z_]+_\d+\]/.test(m.text);
          return (
            <div
              key={m.id}
              className={`rounded-xl px-3 py-2 text-xs whitespace-pre-wrap break-words ${
                m.role === 'user'
                  ? 'bg-slate-800/90 text-slate-100 ml-6 border border-slate-700'
                  : 'bg-slate-950/90 text-slate-200 mr-6 border border-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="font-semibold text-[11px] uppercase tracking-wider text-slate-400">
                  {m.role === 'user' ? 'Sent to AI' : 'Mock AI Reply'}
                </span>
                {m.role === 'assistant' && hasPlaceholders && !m.restored && (
                  <button
                    type="button"
                    onClick={() => handleRestoreMessage(m.id)}
                    className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 hover:bg-sky-500/25 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Restore real values locally
                  </button>
                )}
                {m.restored && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                    <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                    Restored locally
                  </span>
                )}
              </div>
              <p>{m.text}</p>
            </div>
          );
        })}
      </div>

      {pendingWarning && (
        <div
          role="alert"
          className="rounded-xl border border-amber-500/40 bg-amber-950/40 px-3 py-2 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            {pendingWarning}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => sendMessage(input, true)}
              className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400 cursor-pointer"
            >
              Mask &amp; Send
            </button>
            <button
              type="button"
              onClick={() => {
                setPendingWarning(null);
                const msg: ChatMessage = {
                  id: `u_${Date.now()}`,
                  role: 'user',
                  text: input.trim(),
                };
                const bot: ChatMessage = {
                  id: `a_${Date.now() + 1}`,
                  role: 'assistant',
                  text: buildDeterministicMockReply(input.trim()),
                };
                setMessages((prev) => [...prev, msg, bot]);
                setInput('');
              }}
              className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700 cursor-pointer"
            >
              Send anyway
            </button>
          </div>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage(input, false);
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            if (pendingWarning) setPendingWarning(null);
          }}
          placeholder="Try typing: My email is alex.fake@example.test..."
          aria-label="Practice chat message"
          className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500/60"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
          Send
        </button>
      </form>
    </section>
  );
}
