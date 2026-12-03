"use client";

import dynamic from "next/dynamic";

/** The class-join flow loads as its own chunk, only when a learner opens it. */
export const ClassCodeEntryLazy = dynamic(() => import("./ClassCodeEntry"), {
  ssr: false,
  loading: () => <div className="h-[180px]" aria-busy="true" />,
});
