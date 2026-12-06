"use client";

import dynamic from "next/dynamic";

/**
 * /welcome opens on the level step. The topic and AI-help steps (their code, their strings and the
 * catalog search they use) each load as their own chunk when the learner reaches them (Session 10:
 * every student route at least 10 KB under the first-load budget).
 */
export const WelcomeTopicStepLazy = dynamic(() => import("./WelcomeTopicStep"), {
  ssr: false,
  loading: () => <div className="h-[320px]" aria-busy="true" />,
});

export const WelcomeAiStepLazy = dynamic(() => import("./WelcomeAiStep"), {
  ssr: false,
  loading: () => <div className="h-[280px]" aria-busy="true" />,
});
