"use client";

import React from "react";
import Link from "next/link";
import type { AdminCatalogCoverageResponse } from "@gaps/contracts";
import type { ContentReviewQueue } from "@gaps/contracts/content-review";
import { ConsoleFrame, DataTable, useApi } from "@/components/console/ConsoleUi";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

const counts = (c: { reviewed: number; draft: number }) =>
  C.reviewCounts.replace("{reviewed}", String(c.reviewed)).replace("{draft}", String(c.draft));

export function ReviewQueueClient() {
  const queue = useApi<ContentReviewQueue>("/api/v1/admin/content-review");
  return (
    <ConsoleFrame heading={C.reviewHeading}>
      <p className="font-body text-[15px] text-text">{C.reviewLead}</p>
      <V2TopicsSkimAndApprove />
      <CatalogTopicsToReview />
      {queue.error ? <p role="alert">{C.loadError}</p> : null}
      {!queue.data && !queue.error ? <p role="status">{C.loading}</p> : null}
      {queue.data ? (
        <p className="font-body text-[15px] font-semibold text-ink" data-testid="review-counts">
          {counts(queue.data.counts)}
        </p>
      ) : null}
      {queue.data?.courses.map((course) => (
        <section
          key={course.courseId}
          className="space-y-3"
          data-testid={`review-course-${course.courseId}`}
        >
          <h2 className="font-display text-[20px] font-bold text-ink">
            {course.title}{" "}
            <span className="font-body text-[14px] text-muted">{counts(course.counts)}</span>
          </h2>
          {course.concepts.map((concept) => (
            <div key={concept.conceptId} className="space-y-2">
              <h3 className="font-body text-[16px] font-bold text-ink">
                {concept.title}{" "}
                <span className="text-[14px] font-normal text-muted">{counts(concept.counts)}</span>
              </h3>
              <DataTable
                caption={concept.title}
                headers={[C.reviewColKind, C.reviewColTitle, C.reviewColState, ""]}
              >
                {concept.entries.map((e) => (
                  <tr
                    key={`${e.kind}:${e.id}`}
                    className="border-t border-line"
                    data-testid={`review-entry-${e.id}`}
                  >
                    <td className="px-3 py-2">{C.reviewKind[e.kind]}</td>
                    <td className="px-3 py-2 font-semibold">{e.title}</td>
                    <td className="px-3 py-2">{C.reviewState[e.state]}</td>
                    <td className="px-3 py-2">
                      <Link
                        href={`/console/review/${e.kind}/${encodeURIComponent(e.id)}`}
                        prefetch={false}
                        className="inline-flex min-h-[44px] items-center font-semibold text-ink underline ui-focus-ring"
                      >
                        {`${C.reviewOpen} ${e.title}`}
                      </Link>
                    </td>
                  </tr>
                ))}
              </DataTable>
            </div>
          ))}
        </section>
      ))}
    </ConsoleFrame>
  );
}

/**
 * Session 15: built catalog topics and whether staff reviewed them for under-13 use; each opens
 * /console/review/catalog/<slug>.
 */
function CatalogTopicsToReview() {
  const coverage = useApi<AdminCatalogCoverageResponse>("/api/v1/admin/catalog/status");
  const built = coverage.data?.topics.filter((t) => t.buildStatus === "built") ?? [];
  if (built.length === 0) return null;
  return (
    <section className="space-y-2" data-testid="review-catalog-topics">
      <h2 className="font-display text-[20px] font-bold text-ink">{C.catalogReviewHeading}</h2>
      <p className="font-body text-[15px] text-text">{C.catalogReviewLead}</p>
      <DataTable caption={C.catalogReviewHeading} headers={[C.reviewColTitle, C.reviewColState]}>
        {built.map((t) => (
          <tr key={t.slug} className="border-t border-line">
            <td className="px-3 py-2">
              <Link
                href={`/console/review/catalog/${encodeURIComponent(t.slug)}`}
                prefetch={false}
                className="font-semibold text-primary-deep underline"
              >
                {t.title}
              </Link>
            </td>
            <td className="px-3 py-2">
              {t.reviewedForUnder13 ? C.catalogReviewed : C.reviewState.draft}
            </td>
          </tr>
        ))}
      </DataTable>
    </section>
  );
}

interface UnreviewedV2TopicDto {
  courseId: string;
  slug: string;
  title: string;
  subject: string;
  level: string;
  conceptCount: number;
  report: {
    concepts: {
      key: string;
      title: string;
      knowledgeType: string;
      itemsKept: number;
      itemsDropped: number;
      dropReasons: string[];
    }[];
    usage: { calls: number; inTok: number; outTok: number };
    costInr: number;
    promptVersions: { map: string; author: string; solver: string; critic: string };
  } | null;
  sampledConcepts: {
    key: string;
    title: string;
    objective: string;
    knowledgeType: string;
    keyIdea: string;
    hook: { line: string };
    explanations: { route: string; body: string }[];
    misconceptions: { id: string; title: string }[];
    items: { id: string; role: string; kind: string; prompt: string }[];
  }[];
}

function V2TopicsSkimAndApprove() {
  const v2 = useApi<{ topics: UnreviewedV2TopicDto[] }>("/api/v1/admin/review/v2-topics");
  const [handled, setHandled] = React.useState<Record<string, string>>({});
  const topics = (v2.data?.topics ?? []).filter((t) => !handled[t.courseId]);
  if (topics.length === 0) return null;

  async function decide(courseId: string, action: "approve" | "reject") {
    const res = await fetch("/api/v1/admin/review/v2-topics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ courseId, action }),
    });
    if (res.ok) {
      setHandled((prev) => ({ ...prev, [courseId]: action }));
    }
  }

  return (
    <section className="space-y-4" data-testid="review-v2-topics">
      <h2 className="font-display text-[20px] font-bold text-ink">
        Generated v2 topics — skim &amp; approve
      </h2>
      {topics.map((t) => (
        <div
          key={t.courseId}
          className="space-y-3 rounded-[var(--radius-md)] border border-line bg-surface p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-body text-[16px] font-bold text-ink">
                {t.title} (Class {t.level} · {t.subject})
              </h3>
              {t.report ? (
                <p className="font-body text-[13px] text-muted">
                  {t.conceptCount} concepts · {t.report.usage.calls} calls ·{" "}
                  {(t.report.usage.inTok + t.report.usage.outTok).toLocaleString()} tok · ₹
                  {t.report.costInr.toFixed(2)} · prompts: {t.report.promptVersions.map}/
                  {t.report.promptVersions.author}/{t.report.promptVersions.solver}/
                  {t.report.promptVersions.critic}
                </p>
              ) : null}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void decide(t.courseId, "approve")}
                className="min-h-[44px] rounded bg-green-ink px-3 py-1.5 font-body text-[14px] font-semibold text-surface"
              >
                Approve for production
              </button>
              <button
                type="button"
                onClick={() => void decide(t.courseId, "reject")}
                className="min-h-[44px] rounded border border-line px-3 py-1.5 font-body text-[14px] font-semibold text-ink"
              >
                Reject
              </button>
            </div>
          </div>

          {t.report ? (
            <ul className="list-disc pl-5 font-body text-[13px] text-text">
              {t.report.concepts.map((c) => (
                <li key={c.key}>
                  <strong>{c.title}</strong> [{c.knowledgeType}] — kept {c.itemsKept}, dropped{" "}
                  {c.itemsDropped}
                  {c.dropReasons.length > 0 ? ` (${c.dropReasons.slice(0, 3).join("; ")})` : ""}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="space-y-2">
            <p className="font-body text-[13px] font-semibold text-ink">
              Random skim sample (2 concepts in full):
            </p>
            {t.sampledConcepts.map((sc) => (
              <details key={sc.key} className="rounded border border-line bg-bg p-3 text-[13px]">
                <summary className="cursor-pointer font-semibold text-ink">
                  {sc.title} [{sc.knowledgeType}] — {sc.objective}
                </summary>
                <div className="mt-2 space-y-1 font-body text-text">
                  <p>
                    <strong>Hook:</strong> {sc.hook.line}
                  </p>
                  <p>
                    <strong>Key idea:</strong> {sc.keyIdea}
                  </p>
                  <p>
                    <strong>Explanations:</strong>{" "}
                    {sc.explanations.map((e) => `${e.route}: ${e.body}`).join(" | ")}
                  </p>
                  <p>
                    <strong>Misconceptions:</strong>{" "}
                    {sc.misconceptions.map((m) => `${m.id} (${m.title})`).join(", ")}
                  </p>
                  <p>
                    <strong>Items ({sc.items.length}):</strong>{" "}
                    {sc.items.map((i) => `[${i.role}/${i.kind}] ${i.prompt}`).join(" • ")}
                  </p>
                </div>
              </details>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
