import React, { useEffect, useRef, useState } from "react";
import type { DailySummary } from "../../types/ledger";
import { useApp } from "../../context/AppContext";
import { ledgerService } from "../../services/ledgerService";
import { updateSyncedAiAccountantMessage } from "../../services/aiAccountantChatService";
import { resolveLedgerMatePeriods } from "../../services/ledgerMateDateResolver";
import { prepareLedgerMateAction, type PendingAction } from "../../services/ledgerMateActionService";
import { useLedgerMateChatHistory } from "../../services/useLedgerMateChatHistory";
import { makeLocalId, now, type ChatMessage, type LocalThread } from "../../services/ledgerMateChatUtils";
import { sendLedgerMateMessage } from "../../services/ledgerMateAiService";
import { useReducedMotion } from "motion/react";
import { useConfirmation } from "../common/useConfirmation";
import { LedgerMateSurface } from "./LedgerMateSurface";
import { useLedgerMateHealth } from "./useLedgerMateHealth";
import { waitForLedgerMateContext } from "../../services/ledgerMateRequest";

export const AiAccountantPanel: React.FC<{
  summary: DailySummary;
  userId: string;
  organizationId: string;
  isCloudAccount: boolean;
  isDemoMode?: boolean;
}> = ({ summary, userId, organizationId, isCloudAccount, isDemoMode = false }) => {
  const { showToast } = useApp();
  const { confirm, confirmationDialog } = useConfirmation();
  const reduced = useReducedMotion();
  const followLatest = useRef(true);
  const chat = useLedgerMateChatHistory({ userId, organizationId, isCloudAccount });
  const [input, setInput] = useState("");
  const { health, setHealth, checking, refreshHealth } = useLedgerMateHealth(userId, organizationId, !isDemoMode);
  const [sending, setSending] = useState(false);
  const [canStop, setCanStop] = useState(false);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showActionDetails, setShowActionDetails] = useState(false);
  const activeThreadRef = chat.activeThreadRef;
  const endRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const workRef = useRef(false);
  const online = !isDemoMode && health?.status === "ready";
  const request = useRef<AbortController | null>(null);
  const epoch = useRef(0);
  const [failedResponse, setFailedResponse] = useState<{ question: string; base: ChatMessage[]; index?: number } | null>(null);
  useEffect(() => {
    setInput(""); setPendingAction(null); setFailedResponse(null); setSending(false); setCanStop(false); setActionBusy(false); setHistoryOpen(false); workRef.current = false;
    return () => { epoch.current += 1; request.current?.abort(); };
  }, [userId, organizationId, isCloudAccount]);

  useEffect(() => { const scroller = endRef.current?.parentElement; if (scroller && followLatest.current && typeof scroller.scrollTo === "function") scroller.scrollTo({ top: scroller.scrollHeight, behavior: reduced || sending ? "auto" : "smooth" }); }, [chat.messages, reduced, sending]);

  const createThread = async () => {
    if (workRef.current || sending || actionBusy) return;
    workRef.current = true;
    followLatest.current = true;
    setPendingAction(null);
    setFailedResponse(null);
    setHistoryOpen(false);
    setInput("");
    try {
      await chat.createThread();
      textareaRef.current?.focus();
    } finally {
      workRef.current = false;
    }
  };

  const chooseThread = async (thread: LocalThread) => {
    if (thread.id === chat.activeThreadId && !chat.historyError) { setHistoryOpen(false); return; }
    if (workRef.current || sending || actionBusy) return;
    followLatest.current = true;
    setPendingAction(null);
    setFailedResponse(null);
    setHistoryOpen(false);
    await chat.activateThread(thread);
    textareaRef.current?.focus();
  };

  const confirmPendingAction = async () => {
    if (!pendingAction || actionBusy || workRef.current) return;
    workRef.current = true;
    setActionBusy(true);
    chat.setError(null);
    setPendingAction((current) => current ? { ...current, submitted: true } : current);
    try {
      let response: string;
      let queued = false;
      if (pendingAction.kind === "create") {
        const draft = pendingAction.draftId
          ? { id: pendingAction.draftId }
          : await ledgerService.createTransactionDraft(pendingAction.payload, userId);
        if (!pendingAction.draftId) setPendingAction((current) => current?.kind === "create" ? { ...current, draftId: draft.id } : current);
        const posted = await ledgerService.postTransactionDraft(draft.id, pendingAction.accountId);
        if (!posted.transaction && !posted.isQueuedOffline) throw new Error("Transaction could not be verified after posting.");
        queued = posted.isQueuedOffline;
        response = posted.isQueuedOffline
          ? "Entry pending on this device. It will post when connected."
          : "Entry posted to your cashbook.";
      } else if (pendingAction.kind === "edit") {
        await ledgerService.editTransaction(pendingAction.transaction.id, { amount_paisa: pendingAction.amountPaisa }, pendingAction.transaction.updated_at);
        response = "Amount updated. The change is recorded in the entry history.";
      } else {
        await ledgerService.voidTransaction(pendingAction.transaction.id, "Voided by user through LedgerMate AI", pendingAction.transaction.updated_at);
        response = "Entry voided. Its history is retained.";
      }
      const synced = await chat.syncMessage({ role: "assistant", content: response, createdAt: now() });
      chat.setMessages((current) => [...current, synced]);
      setPendingAction(null);
      showToast(queued ? "warning" : "success", queued ? "Entry pending" : "Cash Book updated", queued ? "Retained on this device until posting is confirmed." : "The change is recorded.");
    } catch (actionError) {
      chat.setError(actionError instanceof Error ? `${actionError.message} No success was reported.` : "Ledger action failed. No success was reported.");
    } finally {
      setActionBusy(false);
      workRef.current = false;
    }
  };

  const runAssistant = async (question: string, baseMessages: ChatMessage[], replaceIndex?: number, lockHeld = false) => {
    if ((workRef.current && !lockHeld) || sending || !question.trim() || !online) return;
    if (!lockHeld) workRef.current = true;
    const threadId = activeThreadRef.current, currentEpoch = epoch.current;
    const controller = new AbortController(); request.current = controller;
    const current = () => epoch.current === currentEpoch && activeThreadRef.current === threadId;
    setFailedResponse(null);
    setSending(true);
    setCanStop(true);
    chat.setError(null);
    const assistantId = makeLocalId();
    const previousMessage = replaceIndex === undefined ? undefined : chat.messagesRef.current[replaceIndex];
    const draftMessage: ChatMessage = { id: assistantId, role: "assistant", content: "", createdAt: now(), responseState: "interrupted" };
    if (replaceIndex === undefined) chat.setMessages(baseMessages);
    else chat.setMessages((current) => current.map((item, index) => index === replaceIndex ? { ...previousMessage!, content: "", responseState: "interrupted" } : item));

    try {
      const { periods } = resolveLedgerMatePeriods(question, baseMessages.slice(0, -1).filter(item => !item.responseState), summary.business_date);
      const context = {
        periods: periods.map(({ startDate, endDate }) => ({ startDate, endDate })),
        includeBalances: /\b(balance|bank|cash drawer|wallet)\b/i.test(question),
      };
      controller.signal.throwIfAborted();
      if (!current()) return;
      let result: Awaited<ReturnType<typeof sendLedgerMateMessage>>;
      try {
        result = await waitForLedgerMateContext(sendLedgerMateMessage(baseMessages.filter(item => !item.responseState), context, (delta) => {
          if (!current() || controller.signal.aborted) return;
          chat.setMessages((current) => {
            if (replaceIndex !== undefined) return current.map((item, index) => index === replaceIndex ? { ...item, content: item.content + delta } : item);
            const exists = current.some((item) => item.id === assistantId);
            return exists ? current.map((item) => item.id === assistantId ? { ...item, content: item.content + delta } : item) : [...current, { ...draftMessage, content: delta }];
          });
        }, controller.signal), controller.signal);
      } catch (providerError) {
        if (!controller.signal.aborted && current()) void refreshHealth();
        throw providerError;
      }
      if (!current() || controller.signal.aborted) return;
      setCanStop(false);
      setHealth({ status: "ready", provider: "Groq", model: result.model });
      const finalMessage: ChatMessage = replaceIndex === undefined
        ? { ...draftMessage, content: result.reply, responseState: undefined }
        : { ...previousMessage!, content: result.reply, responseState: undefined, createdAt: now() };
      if (replaceIndex !== undefined && finalMessage.id && !finalMessage.id.startsWith("local-")) {
        try {
          await updateSyncedAiAccountantMessage({ userId, organizationId }, threadId!, finalMessage.id, finalMessage.content);
          if (!current()) return;
          chat.setSyncStatus("synced");
        } catch (syncError) {
          if (!current()) return;
          chat.setSyncStatus("error");
          chat.setError(syncError instanceof Error ? `${syncError.message} The regenerated answer remains in this chat.` : "Regenerated answer could not sync.");
        }
      } else {
        const saved = await chat.syncMessage(finalMessage);
        finalMessage.id = saved.id || finalMessage.id;
      }
      if (!current() || controller.signal.aborted) return;
      chat.setMessages((current) => replaceIndex === undefined
        ? current.map((item) => item.id === assistantId ? finalMessage : item)
        : current.map((item, index) => index === replaceIndex ? finalMessage : item));
    } catch (requestError) {
      if (current()) {
        let retryIndex = replaceIndex;
        if (replaceIndex === undefined) {
          const index = chat.messagesRef.current.findIndex(item => item.id === assistantId);
          if (index >= 0) { retryIndex = index; chat.setMessages(items => items.map(item => item.id === assistantId ? { ...item, responseState: "interrupted" } : item)); }
        } else if (previousMessage) chat.setMessages(items => items.map((item, index) => index === replaceIndex ? previousMessage : item));
        setFailedResponse({ question, base: baseMessages, index: retryIndex });
        chat.setError(controller.signal.aborted ? "Response stopped. Your question is retained." : requestError instanceof Error ? requestError.message : "LedgerMate could not complete this request.");
      }
    } finally {
      if (request.current === controller) request.current = null;
      if (current()) { setSending(false); setCanStop(false); if (!lockHeld) workRef.current = false; }
    }
  };

  const handleSend = async (event?: React.FormEvent, suggested?: string) => {
    event?.preventDefault();
    const content = (suggested || input).trim();
    if (!content || workRef.current || sending || pendingAction || chat.syncStatus === "loading" || chat.historyError) return;
    if (!online) {
      chat.setError("LedgerMate is offline. Reconnect and retry your question; no message was sent.");
      return;
    }
    workRef.current = true;
    const sendEpoch = epoch.current;
    setFailedResponse(null);
    followLatest.current = true;
    setSending(true);
    chat.setError(null);
    const userMessage: ChatMessage = { role: "user", content, createdAt: now() };
    const nextMessages = [...chat.messages, userMessage];
    chat.setMessages(nextMessages);
    setInput("");
    try {
      const syncedUser = await chat.syncMessage(userMessage);
      if (sendEpoch !== epoch.current) return;
      if (syncedUser.id) {
        nextMessages[nextMessages.length - 1] = syncedUser;
        chat.setMessages(nextMessages.slice());
      }
      const action = await prepareLedgerMateAction(content, chat.messages.filter(item => !item.responseState), summary);
      if (sendEpoch !== epoch.current) return;
      if (action && "clarification" in action) {
        const synced = await chat.syncMessage({ role: "assistant", content: action.clarification, createdAt: now() });
        chat.setMessages((current) => [...current, synced]);
        return;
      }
      if (action && "pending" in action) {
        setPendingAction(action.pending);
        const synced = await chat.syncMessage({ role: "assistant", content: "Review the details below before applying this change.", createdAt: now() });
        chat.setMessages((current) => [...current, synced]);
        return;
      }
      await runAssistant(content, nextMessages, undefined, true);
    } catch (sendError) {
      chat.setError(sendError instanceof Error ? sendError.message : "Could not prepare your request.");
    } finally {
      if (sendEpoch === epoch.current) { workRef.current = false; setSending(false); }
    }
  };

  const regenerate = async (index: number) => {
    if (workRef.current || sending || chat.messages[index]?.role !== "assistant") return;
    let userIndex = index - 1;
    while (userIndex >= 0 && chat.messages[userIndex].role !== "user") userIndex -= 1;
    if (userIndex < 0) return;
    await runAssistant(chat.messages[userIndex].content, [...chat.messages.slice(0, index)], index);
  };

  const copyMessage = async (message: string) => {
    try {
      await navigator.clipboard.writeText(message);
      showToast("success", "Copied", "Response copied to clipboard.");
    } catch {
      chat.setError("Clipboard access is unavailable in this browser.");
    }
  };

  return <>{confirmationDialog}<LedgerMateSurface
    activeThread={chat.activeThread}
    threads={chat.threads}
    messages={chat.messages}
    error={chat.error}
    online={online}
    checking={checking}
    sending={sending}
    actionBusy={actionBusy}
    syncStatus={chat.syncStatus}
    listLoading={chat.listLoading} listError={chat.listError} historyError={chat.historyError}
    onRetryThreads={() => { void chat.refreshThreads(); }} onRetryHistory={() => { void chat.retryHistory(); }}
    canRetryResponse={Boolean(failedResponse)} onRetryResponse={() => { if (failedResponse) void runAssistant(failedResponse.question, failedResponse.base, failedResponse.index); }}
    onStop={() => request.current?.abort()} canStop={canStop}
    healthModel={health?.model || "openai/gpt-oss-20b"}
    cloudAvailable={!isDemoMode}
    input={input}
    pendingAction={pendingAction}
    historyOpen={historyOpen}
    showActionDetails={showActionDetails}
    onConversationScroll={event => { const element = event.currentTarget; followLatest.current = element.scrollHeight - element.scrollTop - element.clientHeight < 96; }}
    endRef={endRef}
    textareaRef={textareaRef}
    setInput={setInput}
    setError={chat.setError}
    setHistoryOpen={setHistoryOpen}
    setShowActionDetails={setShowActionDetails}
    onCreateThread={() => { void createThread(); }}
    onChooseThread={(thread) => { void chooseThread(thread); }}
    onClearHistory={() => { void confirm({ title: "Clear this conversation?", description: "This removes its messages from your saved chat history. Your cashbook records are kept.", action: "Clear conversation" }).then(approved => { if (approved) void chat.clearHistory(sending, actionBusy); }); }}
    onSend={(event, suggestion) => { void handleSend(event, suggestion); }}
    onCopy={(content) => { void copyMessage(content); }}
    onRegenerate={(index) => { void regenerate(index); }}
    onConfirmAction={() => { void confirmPendingAction(); }}
    onCancelAction={() => setPendingAction(null)}
    onRefresh={() => { void refreshHealth(); }}
  /></>;
};
