import React, { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { ArrowUp, ArrowUpRight, BookOpenText, ChartNoAxesCombined, PieChart, ReceiptText, Wallet, Check, ChevronDown, Copy, History, LoaderCircle, MessageSquarePlus, RefreshCw, Trash2, X } from "lucide-react";
import { MarkdownMessage } from "./LedgerMateMarkdown";
import type { PendingAction } from "../../services/ledgerMateActionService";
import { formatTime, type ChatMessage, type LocalThread } from "../../services/ledgerMateChatUtils";
interface LedgerMateSurfaceProps {
  activeThread: LocalThread | null; threads: LocalThread[]; messages: ChatMessage[]; error: string | null;
  online: boolean; checking: boolean; sending: boolean; actionBusy: boolean;
  syncStatus: "loading" | "synced" | "local" | "error"; healthModel: string; input: string;
  pendingAction: PendingAction | null; historyOpen: boolean; showActionDetails: boolean;
  endRef: MutableRefObject<HTMLDivElement | null>; textareaRef: MutableRefObject<HTMLTextAreaElement | null>;
  setInput: Dispatch<SetStateAction<string>>; setError: Dispatch<SetStateAction<string | null>>;
  setHistoryOpen: Dispatch<SetStateAction<boolean>>; setShowActionDetails: Dispatch<SetStateAction<boolean>>;
  onCreateThread: () => void; onChooseThread: (thread: LocalThread) => void; onClearHistory: () => void;
  onSend: (event?: React.FormEvent, suggested?: string) => void; onCopy: (content: string) => void;
  onRegenerate: (index: number) => void; onConfirmAction: () => void; onCancelAction: () => void; onRefresh: () => void;
  onConversationScroll?: React.UIEventHandler<HTMLDivElement>;
  listLoading?: boolean; listError?: string | null; historyError?: string | null;
  onRetryThreads?: () => void; onRetryHistory?: () => void;
  canRetryResponse?: boolean; onRetryResponse?: () => void; onStop?: () => void; canStop?: boolean;
}
const suggestions = [
  { label: "Today's activity", icon: ReceiptText, question: "Summarize today's income and expenses." },
  { label: "Where money went", icon: PieChart, question: "Show my largest expense categories this month." },
  { label: "Account balances", icon: Wallet, question: "What are my current cash and bank balances?" },
  { label: "This month's result", icon: ChartNoAxesCombined, question: "Summarize this month's income, expenses and net result." },
];
export const LedgerMateSurface: React.FC<LedgerMateSurfaceProps> = ({
  activeThread, threads, messages, error, online, checking, sending, actionBusy, syncStatus,
  input, pendingAction, historyOpen, showActionDetails, endRef, textareaRef,
  setInput, setError, setHistoryOpen, setShowActionDetails, onCreateThread, onChooseThread,
  onClearHistory, onSend, onCopy, onRegenerate, onConfirmAction, onCancelAction, onRefresh, onConversationScroll,
  listLoading, listError, historyError, onRetryThreads, onRetryHistory,
  canRetryResponse, onRetryResponse, onStop, canStop,
}) => {
  const closeHistory = useRef<HTMLButtonElement>(null);
  const historyTrigger = useRef<HTMLButtonElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error && !sending && !actionBusy) errorRef.current?.focus(); }, [error, sending, actionBusy]);
  useEffect(() => { const field = textareaRef.current; if (field) { field.style.height = "auto"; field.style.height = `${Math.min(field.scrollHeight, 160)}px`; } }, [input, textareaRef]);
  useEffect(() => { if (historyOpen) closeHistory.current?.focus(); }, [historyOpen]);
  const dismissHistory = () => { setHistoryOpen(false); requestAnimationFrame(() => historyTrigger.current?.focus()); };
  return <section className="ledgermate" aria-label="LedgerMate AI" data-history-open={historyOpen}>
  {historyOpen && <aside className="lm-history-panel" aria-label="Conversation history" onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); dismissHistory(); } }}>
    <div className="lm-history-heading"><h2>Conversations</h2><button className="icon-button" type="button" ref={closeHistory} aria-label="Close history" onClick={dismissHistory}><X size={17} /></button></div>
    <button className="lm-history-new" type="button" onClick={onCreateThread} disabled={sending || actionBusy}><MessageSquarePlus size={17} />New chat</button>
    <div className="lm-history-list">
      {listLoading && <p role="status" className="lm-history-empty">Loading conversations…</p>}
      {listError && <div className="lm-history-error" role="alert"><p>{listError}</p><button type="button" onClick={onRetryThreads} disabled={listLoading}>Retry history list</button></div>}
      {!threads.length && !listLoading && !listError && <p className="lm-history-empty">Your conversations will appear here.</p>}
      {threads.map(thread => <button key={thread.id} type="button" className={`lm-history-item ${thread.id === activeThread?.id ? "is-active" : ""}`} aria-current={thread.id === activeThread?.id ? "page" : undefined} onClick={() => onChooseThread(thread)} disabled={sending || actionBusy}>
        <strong>{thread.title}</strong><small>{thread.localOnly ? "On this device" : Number.isNaN(Date.parse(thread.updated_at)) ? "Date unavailable" : new Intl.DateTimeFormat("en-PK", { month: "short", day: "numeric" }).format(new Date(thread.updated_at))}</small>
      </button>)}
    </div>
  </aside>}
  <div className="lm-main">
    <header className="lm-header">
      <div className="lm-title-group"><h1>LedgerMate<span>AI</span></h1>{activeThread && <p title={activeThread.title}>{activeThread.title}</p>}</div>
      <div className="lm-header-actions">
        <button type="button" className={`lm-action-button ${historyOpen ? "is-selected" : ""}`} ref={historyTrigger} aria-label="Conversation history" aria-expanded={historyOpen} onClick={() => setHistoryOpen(open => !open)}><History size={18} /><span>History</span></button>
        <button type="button" className="lm-action-button" aria-label="New chat" onClick={onCreateThread} disabled={sending || actionBusy}><MessageSquarePlus size={18} /><span>New chat</span></button>
        {messages.length > 0 && <button type="button" className="icon-button" onClick={onClearHistory} disabled={sending || actionBusy || syncStatus === "loading"} aria-label="Clear current chat" title="Clear conversation"><Trash2 size={17} /></button>}
      </div>
    </header>
    <div className="lm-workspace-status" aria-label="Assistant status"><span className="lm-connection" data-ready={online} role="status"><i aria-hidden="true" />{checking ? "Connecting…" : online ? "Ready" : "Unavailable"}</span><span>{syncStatus === "loading" ? "Opening chat…" : syncStatus === "synced" ? "Chat synced" : syncStatus === "error" ? "Chat sync pending" : "Chat on this device"}</span></div>
    <div className="lm-messages" onScroll={onConversationScroll} aria-label="Conversation" aria-busy={syncStatus === "loading"}>
      {syncStatus === "loading" && <div className="lm-history-loading" role="status"><LoaderCircle className="lm-spin" size={18} />Opening conversation…</div>}
      {historyError && <div className="lm-history-error" role="alert"><p>This conversation could not be fully loaded. {historyError}</p><button type="button" onClick={onRetryHistory}>Retry conversation</button><button type="button" onClick={onCreateThread}>Start new chat</button></div>}
      {!messages.length && syncStatus !== "loading" && !historyError && <div className="lm-empty-state">
        <span className="lm-bookmark" aria-hidden="true"><BookOpenText size={32} /></span><h2>Ask your cashbook.</h2>
        <div className="lm-suggestions">{suggestions.map(({ label, icon: Icon, question }) => <button key={label} type="button" onClick={() => { setInput(question); textareaRef.current?.focus(); }} disabled={sending}><Icon className="lm-suggestion-icon" size={19} aria-hidden="true" /><span>{label}</span><ArrowUpRight size={16} aria-hidden="true" /></button>)}</div>
      </div>}
      {messages.map((message, index) => <article key={message.id || `${message.createdAt}-${index}`} className={`lm-message-row ${message.role}`}>
        <div className="lm-message-main">
          <div className={`lm-bubble ${message.role}`}>
            {message.responseState === "interrupted" && <p className="lm-incomplete">{sending ? "Response in progress" : "Incomplete response · Check your records before using these figures."}</p>}
            {message.role === "assistant" ? message.content ? <MarkdownMessage content={message.content} /> : <span className="lm-streaming-caret" role="status" aria-label="LedgerMate is responding" /> : <p>{message.content}</p>}
          </div>
          <div className="lm-message-footer"><time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time>
            {message.role === "assistant" && message.content && !message.responseState && <div className="lm-message-tools"><button type="button" onClick={() => onCopy(message.content)} disabled={sending} aria-label="Copy response"><Copy size={15} /></button><button type="button" onClick={() => onRegenerate(index)} disabled={sending || actionBusy || Boolean(pendingAction) || !online || Boolean(historyError)} aria-label="Regenerate response"><RefreshCw size={15} /></button></div>}
          </div>
        </div>
      </article>)}
      {sending && !messages.some(message => message.role === "assistant" && !message.content) && <div className="lm-thinking" role="status"><span /><span /><span /><small>Looking at your question…</small></div>}
      {pendingAction && <div className="lm-confirm-card">
        <h2>{pendingAction.kind === "create" ? "Review entry" : pendingAction.kind === "edit" ? "Review amount change" : "Review void"}</h2>
        <div className="lm-confirm-details">{pendingAction.preview.split("\n").map(item => { const [label, ...value] = item.split(":"); return <div key={label}><span>{label}</span><strong>{value.join(":").trim()}</strong></div>; })}</div>
        <button className="lm-details-toggle" type="button" aria-expanded={showActionDetails} onClick={() => setShowActionDetails(value => !value)}>What happens next?<ChevronDown size={15} /></button>
        {showActionDetails && <p className="lm-confirm-note">Confirm applies this change. Cancel keeps your records unchanged.{pendingAction.submitted && " A submitted action may still be pending; use Retry to check its result."}</p>}
        <div className="lm-confirm-actions"><button type="button" className="button button-secondary" disabled={actionBusy || Boolean(pendingAction.submitted)} onClick={onCancelAction}>Cancel</button><button type="button" className="button button-primary" disabled={actionBusy} onClick={onConfirmAction}>{actionBusy ? <LoaderCircle className="lm-spin" size={16} /> : <Check size={16} />}{actionBusy ? "Posting…" : pendingAction.submitted ? "Retry action" : pendingAction.kind === "create" ? "Post entry" : pendingAction.kind === "edit" ? "Update amount" : "Void entry"}</button></div>
      </div>}
      <div ref={endRef} />
    </div>
    <div className="lm-composer-area">
      {error && <div ref={errorRef} tabIndex={-1} className="lm-error" role="alert"><span>{error}</span><button type="button" aria-label="Dismiss error" onClick={() => setError(null)}><X size={16} /></button></div>}
      {canRetryResponse && <div className="lm-response-recovery"><span>Your question is retained.</span><button type="button" onClick={onRetryResponse} disabled={sending || !online || checking || Boolean(historyError)}>Retry response</button></div>}
      {sending && canStop && <div className="lm-response-recovery" role="status"><span>Preparing your response…</span><button type="button" onClick={onStop}>Stop response</button></div>}
      {!online && !checking && <div className="lm-offline-banner"><span>Draft a question while reconnecting.</span><button type="button" onClick={onRefresh}><RefreshCw size={14} />Retry connection</button></div>}
      <form className="lm-composer-wrap" onSubmit={event => onSend(event)}>
        <div className="lm-composer"><textarea ref={textareaRef} value={input} onChange={event => setInput(event.target.value)} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder="Ask LedgerMate…" rows={1} maxLength={12000} disabled={sending || syncStatus === "loading" || Boolean(pendingAction) || Boolean(historyError)} aria-label="Message LedgerMate AI" />
          <button className="lm-send-button" type="submit" aria-label="Send message" disabled={!input.trim() || !online || checking || sending || syncStatus === "loading" || Boolean(pendingAction) || Boolean(historyError)}>{sending ? <LoaderCircle className="lm-spin" size={19} /> : <ArrowUp size={20} />}</button>
        </div>
        <div className="lm-composer-hint"><span>{checking ? "Connecting to assistant…" : syncStatus === "error" ? "Chat sync needs attention" : "Check figures against your records."}</span></div>
      </form>
    </div>
  </div>
</section>;
};
