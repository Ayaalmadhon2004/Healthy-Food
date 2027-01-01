"use client";

import { useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import type { ChatAnswerMode, FeedbackRequest } from "@/lib/rag/types";
import type { AssistantDict } from "./types";

interface Props {
  requestId: string;
  mode: ChatAnswerMode;
  t: AssistantDict;
}

type Rating = FeedbackRequest["rating"];

const OPTIONS = [
  { rating: "up", Icon: ThumbsUp },
  { rating: "down", Icon: ThumbsDown },
] as const;

/** Thumbs up / thumbs down under one answer. Only the request id, the rating and the reply mode are sent. */
export default function FeedbackButtons({ requestId, mode, t }: Props) {
  const [rating, setRating] = useState<Rating | null>(null);
  const [status, setStatus] = useState<"idle" | "sending" | "thanks" | "failed">("idle");

  const send = async (next: Rating): Promise<void> => {
    if (status === "sending" || next === rating) return;
    const previous = rating;
    setRating(next);
    setStatus("sending");
    const body: FeedbackRequest = { requestId, rating: next, mode };
    try {
      const response = await fetch("/api/chat/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("feedback rejected");
      setStatus("thanks");
    } catch {
      setRating(previous);
      setStatus("failed");
    }
  };

  return (
    <div role="group" aria-label={t.feedback.question} className="mt-3 flex flex-wrap items-center gap-2">
      <span aria-hidden="true" className="text-sm text-ink-mute">{t.feedback.question}</span>
      {OPTIONS.map(({ rating: value, Icon }) => (
        <button
          key={value}
          type="button"
          onClick={() => void send(value)}
          aria-pressed={rating === value}
          aria-label={t.feedback[value]}
          title={t.feedback[value]}
          className="chip inline-flex items-center justify-center min-w-11 min-h-11 sm:min-h-9"
        >
          <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
        </button>
      ))}
      <p role="status" className={`text-sm ${status === "failed" ? "text-brick-800" : "text-ink-mute"}`}>
        {status === "thanks" ? t.feedback.thanks : status === "failed" ? t.feedback.failed : ""}
      </p>
    </div>
  );
}
