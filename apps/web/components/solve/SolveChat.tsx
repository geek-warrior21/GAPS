"use client";

import openTopicMessages from "@/messages/groups/openTopic.json";
import { messageText } from "@/components/common/message-text";
import React, { useState } from "react";
import type { MessageRef, SolveRevealResponse, SolveTurnResponse } from "@gaps/contracts";
import solveMessages from "@/messages/groups/solve.json";

// Only the message groups this file renders (student routes ship only these).
const messages = { solve: solveMessages, openTopic: openTopicMessages };

const T = messages.solve.chat;

interface ChatLine {
  readonly role: "learner" | "tutor" | "notice" | "reveal";
  readonly text: string;
}

/**
 * E4.2 (B7): the recall-first Solve With Me chat. The learner confirms the restated question,
 * then works step by step; "Show me the answer" opens only after they have tried.
 */
export function SolveChat(props: {
  readonly threadId: string;
  readonly restated: string;
  readonly onGuided: (noticeRef: MessageRef | null) => void;
  readonly onRetype: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [lines, setLines] = useState<ChatLine[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [canReveal, setCanReveal] = useState(false);
  const [closed, setClosed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post(path: string, body?: unknown): Promise<Response> {
    return fetch(`/api/v1/solve/${encodeURIComponent(props.threadId)}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  }

  async function turn(body: { action: "confirm" } | { action: "message"; text: string }) {
    setBusy(true);
    setError(null);
    try {
      const res = await post("turn", body);
      if (!res.ok) throw new Error("turn");
      const data = (await res.json()) as SolveTurnResponse;
      if (data.mode === "guided") {
        props.onGuided(data.noticeRef);
        return;
      }
      setLines((prev) => [
        ...prev,
        ...(data.notice
          ? [{ role: "notice" as const, text: messageText(data.noticeRef, messages, data.notice) }]
          : []),
        ...(data.message ? [{ role: "tutor" as const, text: data.message }] : []),
      ]);
      setCanReveal(data.canReveal);
      if (data.closed) {
        setClosed(true);
        setLines((prev) => [...prev, { role: "notice", text: T.closed }]);
      }
    } catch {
      setError(T.error);
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    setConfirmed(true);
    await turn({ action: "confirm" });
  }

  async function send() {
    const text = input.trim();
    if (!text || busy) return;
    setInput("");
    setLines((prev) => [...prev, { role: "learner", text }]);
    await turn({ action: "message", text });
  }

  async function reveal() {
    setBusy(true);
    setError(null);
    try {
      const res = await post("reveal");
      if (!res.ok) throw new Error("reveal");
      const data = (await res.json()) as SolveRevealResponse;
      setLines((prev) => [...prev, { role: "reveal", text: data.message }]);
      setClosed(true);
    } catch {
      setError(T.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4" data-testid="solve-chat">
      <div className="p-4 bg-primary-soft border border-primary-light rounded-[var(--radius-md)] space-y-3">
        <p className="font-body text-[15px] font-semibold text-ink" data-testid="solve-restated">
          {props.restated}
        </p>
        {!confirmed ? (
          <div className="space-y-2">
            <p className="font-body text-[14px] text-ink">{T.confirmPrompt}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={confirm}
                disabled={busy}
                data-testid="solve-confirm"
                className="min-h-[44px] px-4 py-2 bg-primary hover:bg-primary-deep text-white font-body font-bold text-[14px] rounded-[var(--radius-md)] cursor-pointer ui-focus-ring disabled:opacity-50"
              >
                {T.confirmYes}
              </button>
              <button
                type="button"
                onClick={props.onRetype}
                className="min-h-[44px] px-4 py-2 border border-line bg-surface font-body font-bold text-[14px] text-ink rounded-[var(--radius-md)] cursor-pointer ui-focus-ring"
              >
                {T.confirmNo}
              </button>
            </div>
          </div>
        ) : null}
      </div>

      {confirmed ? (
        <>
          <ol className="space-y-2" aria-live="polite" data-testid="solve-transcript">
            {lines.map((line, i) => (
              <li
                key={i}
                data-testid={line.role === "reveal" ? "solve-revealed" : undefined}
                className={
                  line.role === "learner"
                    ? "ml-8 p-3 rounded-[var(--radius-md)] bg-surface-2 border border-line"
                    : "mr-8 p-3 rounded-[var(--radius-md)] bg-surface border border-line"
                }
              >
                <span className="block font-body text-[12px] font-semibold text-muted">
                  {line.role === "learner" ? T.youLabel : T.tutorLabel}
                </span>
                <span className="font-body text-[15px] text-ink leading-[1.45]">{line.text}</span>
              </li>
            ))}
            {busy ? (
              <li className="mr-8 p-3 font-body text-[14px] text-muted">{T.sending}</li>
            ) : null}
          </ol>

          {!closed ? (
            <div className="space-y-3">
              <label htmlFor="solve-reply" className="sr-only">
                {T.replyLabel}
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="solve-reply"
                  type="text"
                  value={input}
                  maxLength={500}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void send();
                  }}
                  placeholder={T.replyPlaceholder}
                  className="flex-1 min-w-0 min-h-[46px] px-4 py-3 rounded-[var(--radius-sm)] border-2 border-line bg-surface-2 font-body text-[15px] text-ink placeholder:text-muted focus:border-primary ui-focus-ring"
                  data-testid="solve-reply"
                />
                <button
                  type="button"
                  onClick={() => void send()}
                  disabled={busy || !input.trim()}
                  className="min-h-[46px] px-5 py-3 bg-primary hover:bg-primary-deep text-white font-body font-bold text-[15px] rounded-[var(--radius-md)] cursor-pointer ui-focus-ring disabled:opacity-50"
                  data-testid="solve-send"
                >
                  {T.send}
                </button>
              </div>
              {canReveal ? (
                <button
                  type="button"
                  onClick={() => void reveal()}
                  disabled={busy}
                  className="min-h-[44px] px-4 py-2 border border-line bg-surface font-body font-bold text-[14px] text-ink rounded-[var(--radius-md)] cursor-pointer ui-focus-ring disabled:opacity-50"
                  data-testid="solve-show-answer"
                >
                  {T.showAnswer}
                </button>
              ) : (
                <p className="font-body text-[13px] text-muted" data-testid="solve-answer-later">
                  {T.showAnswerHint}
                </p>
              )}
            </div>
          ) : null}
        </>
      ) : null}

      {error ? (
        <p role="alert" className="font-body text-[14px] font-semibold text-orange-ink">
          {error}
        </p>
      ) : null}
    </div>
  );
}
