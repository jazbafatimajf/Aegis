import { useState } from 'react';
import { AlertTriangle, Bot, RotateCcw, Send, ShieldCheck } from 'lucide-react';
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
      text: 'Practice Chat (local mock AI): Paste a message with fake secrets or click "Send guarded draft" to watch placeholders flow through and restore locally.',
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
      className="rounded-2xl border border-slate-200/90 bg-slate-50/50 p-4 flex flex-col gap-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-[#E8F7F4] flex items-center justify-center text-[#183A63]">
            <Bot className="w-4 h-4" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-bold text-[#0F172A]">
            Practice Chat{' '}
            <span className="text-xs font-normal text-slate-500">(Local Mock AI — zero network)</span>
          </h3>
        </div>
        {draftFromGuard && (
          <button
            type="button"
            onClick={() => sendMessage(draftFromGuard, true)}
            className="text-xs px-3 py-1 rounded-full bg-[#E8F7F4] hover:bg-[#57B8A6]/30 text-[#183A63] font-semibold border border-[#57B8A6]/40 cursor-pointer transition-colors"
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
              className={`rounded-xl px-3.5 py-2.5 text-xs whitespace-pre-wrap break-words ${
                m.role === 'user'
                  ? 'bg-[#183A63] text-white ml-6 shadow-xs'
                  : 'bg-white text-slate-800 mr-6 border border-slate-200/90 shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <span
                  className={`font-semibold text-[10px] uppercase tracking-wider ${
                    m.role === 'user' ? 'text-[#8EE6D5]' : 'text-slate-400'
                  }`}
                >
                  {m.role === 'user' ? 'Sent to AI' : 'Mock AI Reply'}
                </span>
                {m.role === 'assistant' && hasPlaceholders && !m.restored && (
                  <button
                    type="button"
                    onClick={() => handleRestoreMessage(m.id)}
                    className="inline-flex items-center gap-1 text-[11px] px-2.5 py-0.5 rounded-full bg-[#E8F7F4] text-[#183A63] font-semibold border border-[#57B8A6]/40 hover:bg-[#57B8A6]/25 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    Restore real values locally
                  </button>
                )}
                {m.restored && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3E9B8A]">
                    <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                    Restored locally
                  </span>
                )}
              </div>
              <p className="font-mono text-[11px] leading-relaxed">{m.text}</p>
            </div>
          );
        })}
      </div>

      {pendingWarning && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" aria-hidden="true" />
            {pendingWarning}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => sendMessage(input, true)}
              className="px-3 py-1 rounded-full bg-[#183A63] text-white font-semibold hover:bg-[#0F172A] cursor-pointer"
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
              className="px-3 py-1 rounded-full bg-white text-slate-700 border border-slate-200 hover:bg-slate-100 cursor-pointer"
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
          className="flex-1 rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#57B8A6]"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#0F172A] hover:bg-[#183A63] text-white text-xs font-semibold cursor-pointer transition-colors"
        >
          <Send className="w-3.5 h-3.5 text-[#57B8A6]" aria-hidden="true" />
          Send
        </button>
      </form>
    </section>
  );
}
