"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  Check,
  Cloud,
  Copy,
  Database,
  MessageSquare,
  RefreshCw,
  Send,
  Shield,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "@/components/auth/AuthProvider";
import { gripLiveApi } from "@/services/api/grip-client";

interface ChatTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  dataSourceLabel?: string;
  disclaimer?: string;
}

const SUGGESTED_PROMPTS = [
  "Which MP districts have the highest recurrence rate right now?",
  "Distinguish unverified AI hypotheses from approved root causes.",
  "Which preventive interventions are active vs verified effective?",
  "Summarize recurring Hindi and Hinglish water or power complaints.",
  "Which grievance clusters carry critical or high risk?",
  "What evidence gaps remain before officer sign-off?",
];

export function GripAssistant() {
  const pathname = usePathname();
  const prefersReduced = useReducedMotion();
  const { authStatus, profile, dataMode, getIdToken } = useAuth();

  const isActiveLive = dataMode === "live" && authStatus === "active";
  const effectiveMode: "live" | "synthetic" = isActiveLive ? "live" : "synthetic";

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedInput, setLastFailedInput] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const listEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const turnCounterRef = useRef(0);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth" });
    }
  }, [messages, sending, open, prefersReduced]);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => textareaRef.current?.focus(), 80);
      return () => clearTimeout(timer);
    }
  }, [open]);

  const sendPrompt = async (promptText: string, retryExistingHistory = false) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;

    setError(null);
    setLastFailedInput(null);

    turnCounterRef.current += 1;
    const userTurn: ChatTurn = {
      id: `u-${turnCounterRef.current}`,
      role: "user",
      content: trimmed,
    };

    const nextHistory = retryExistingHistory
      ? messages
      : [...messages, userTurn];

    if (!retryExistingHistory) {
      setMessages(nextHistory);
      setInput("");
    }

    setSending(true);
    try {
      const idToken = effectiveMode === "live" ? await getIdToken() : null;
      if (effectiveMode === "live" && !idToken) {
        setError("Active Firebase authentication token is required for Live Firestore queries.");
        setLastFailedInput(trimmed);
        return;
      }

      const payloadMessages = nextHistory.slice(-16).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const res = await gripLiveApi.chatWithAssistant(
        {
          messages: payloadMessages,
          mode: effectiveMode,
          currentRoute: pathname,
        },
        idToken
      );

      if (!res.ok || !res.data) {
        setError(res.error ?? "GRIP Assistant could not generate a response.");
        setLastFailedInput(trimmed);
        return;
      }

      turnCounterRef.current += 1;
      const assistantTurn: ChatTurn = {
        id: `a-${turnCounterRef.current}`,
        role: "assistant",
        content: res.data.reply,
        dataSourceLabel: res.data.dataSourceLabel,
        disclaimer: res.data.disclaimer,
      };

      setMessages((prev) => [...prev, assistantTurn]);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Network error while contacting GRIP Assistant."
      );
      setLastFailedInput(trimmed);
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 1800);
    } catch {
      // Clipboard unavailable in insecure/headless contexts
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendPrompt(input);
    }
  };

  return (
    <>
      {/* Floating Launcher Button */}
      <div className="fixed bottom-5 right-5 z-40">
        <AnimatePresence>
          {!open ? (
            <motion.button
              type="button"
              onClick={() => setOpen(true)}
              initial={prefersReduced ? { opacity: 1 } : { opacity: 0, scale: 0.92, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={prefersReduced ? { opacity: 0 } : { opacity: 0, scale: 0.92, y: 8 }}
              whileHover={prefersReduced ? undefined : { y: -2 }}
              whileTap={prefersReduced ? undefined : { scale: 0.97 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
              className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-slate-900 text-white border border-slate-700 hover:bg-slate-800 shadow-lg text-xs font-semibold cursor-pointer"
              aria-label="Open GRIP AI Assistant"
            >
              <span className="w-6 h-6 rounded-md bg-blue-700 flex items-center justify-center">
                <Sparkles className="w-3.5 h-3.5 text-white" />
              </span>
              <span>GRIP Assistant</span>
              <span
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                  isActiveLive
                    ? "bg-emerald-900/70 text-emerald-200 border border-emerald-700"
                    : "bg-slate-800 text-slate-300 border border-slate-700"
                }`}
              >
                {isActiveLive ? "Live" : "Demo"}
              </span>
            </motion.button>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Assistant Chat Panel */}
      <AnimatePresence>
        {open ? (
          <motion.section
            role="dialog"
            aria-modal="false"
            aria-label="GRIP AI Assistant"
            initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReduced ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
            transition={{ duration: prefersReduced ? 0 : 0.18, ease: "easeOut" }}
            className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[430px] h-[min(640px,82vh)] flex flex-col bg-white border border-slate-200 rounded-lg shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between gap-3 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-7 h-7 rounded-md bg-blue-700 flex items-center justify-center shrink-0">
                  <MessageSquare className="w-3.5 h-3.5 text-white" />
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate flex items-center gap-2">
                    <span>GRIP Assistant</span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                      Read-Only
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-300 flex items-center gap-1.5 truncate">
                    {isActiveLive ? (
                      <>
                        <Cloud className="w-3 h-3 text-emerald-400 shrink-0" />
                        <span className="truncate">
                          Live Firestore · {profile?.role ?? "active"}
                        </span>
                      </>
                    ) : (
                      <>
                        <Database className="w-3 h-3 text-blue-300 shrink-0" />
                        <span className="truncate">Synthetic Demo Data</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {messages.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMessages([]);
                      setError(null);
                      setLastFailedInput(null);
                    }}
                    title="Clear conversation"
                    aria-label="Clear conversation"
                    className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close GRIP Assistant"
                  className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded-md transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scope Notice Bar */}
            <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[11px] text-slate-600 flex items-center justify-between gap-2 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                <span>
                  {isActiveLive
                    ? profile?.role === "officer"
                      ? "Scoped to authorized officer views only."
                      : "Grounded strictly in authorized Firestore records."
                    : "Grounded strictly in Synthetic Demo Data (not live records)."}
                </span>
              </span>
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 bg-white">
              {messages.length === 0 ? (
                <div className="space-y-4">
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-700 space-y-1.5">
                    <div className="font-semibold text-slate-900">
                      Madhya Pradesh Grievance Intelligence Copilot
                    </div>
                    <p className="leading-relaxed">
                      Ask questions about recurring complaint clusters, multilingual citizen grievances (Hindi, Hinglish, English), root-cause validation gaps, or preventive intervention outcomes.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-slate-500">
                      Suggested Investigations
                    </div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {SUGGESTED_PROMPTS.map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendPrompt(prompt)}
                          className="text-left px-3 py-2 text-xs text-slate-700 bg-slate-50 hover:bg-blue-50/70 hover:text-blue-900 border border-slate-200 hover:border-blue-200 rounded-md transition-colors"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.role === "user";
                  return (
                    <motion.div
                      key={msg.id}
                      initial={prefersReduced ? { opacity: 1 } : { opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.14 }}
                      className={`flex flex-col ${
                        isUser ? "items-end" : "items-start"
                      }`}
                    >
                      <div
                        className={`max-w-[90%] rounded-md px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                          isUser
                            ? "bg-blue-700 text-white"
                            : "bg-slate-50 text-slate-800 border border-slate-200"
                        }`}
                      >
                        {msg.content}
                      </div>

                      {!isUser ? (
                        <div className="mt-1.5 flex items-center gap-2 text-[10px] text-slate-500">
                          <span className="font-mono">
                            {msg.dataSourceLabel ??
                              (isActiveLive ? "Live Firestore" : "Synthetic Demo Data")}
                          </span>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => void handleCopy(msg.id, msg.content)}
                            className="inline-flex items-center gap-1 hover:text-slate-900 transition-colors"
                          >
                            {copiedId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-700" />
                                <span className="text-emerald-700 font-medium">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      ) : null}
                    </motion.div>
                  );
                })
              )}

              {sending ? (
                <div className="flex items-start">
                  <div className="bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:-0.2s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce [animation-delay:-0.1s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 animate-bounce" />
                    <span className="ml-1.5 text-[11px] text-slate-500">
                      Analyzing {isActiveLive ? "live" : "synthetic"} records...
                    </span>
                  </div>
                </div>
              ) : null}

              {error ? (
                <div className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                    <span>{error}</span>
                  </div>
                  {lastFailedInput ? (
                    <button
                      type="button"
                      disabled={sending}
                      onClick={() => void sendPrompt(lastFailedInput, true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-white text-red-800 border border-red-300 hover:bg-red-100 rounded"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Retry
                    </button>
                  ) : null}
                </div>
              ) : null}

              <div ref={listEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendPrompt(input);
              }}
              className="p-3 bg-slate-50 border-t border-slate-200 space-y-2 shrink-0"
            >
              <div className="flex items-end gap-2">
                <textarea
                  ref={textareaRef}
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Ask about clusters, root causes, interventions, or MP districts..."
                  aria-label="Ask GRIP Assistant"
                  className="flex-1 resize-none px-3 py-2 text-xs bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  aria-label="Send message"
                  className="px-3 py-2.5 rounded-md bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white transition-colors shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </div>
              <div className="flex items-center justify-between text-[10px] text-slate-500">
                <span>Read-only copilot · Enter to send, Shift+Enter for newline</span>
                <span>Gemini 3.1 Flash Lite</span>
              </div>
            </form>
          </motion.section>
        ) : null}
      </AnimatePresence>
    </>
  );
}
