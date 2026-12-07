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
