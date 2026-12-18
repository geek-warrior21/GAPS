"use client";

import React, { useState } from "react";
import Link from "next/link";
import type { MetricRateDto, PilotMetricsResponse, RouteMetricRateDto } from "@gaps/contracts";
import { ConsoleFrame, DataTable, useApi } from "@/components/console/ConsoleUi";
import { Button } from "@/components/ui/Button";
import consoleMessages from "@/messages/en.console.json";

const C = consoleMessages.console;

function formatRate(m: MetricRateDto): string {
  if (m.total === 0 || m.rate === null) return `— (0/0)`;
  return `${Math.round(m.rate * 100)}% (${m.count}/${m.total})`;
}

function formatRoutes(routes: readonly RouteMetricRateDto[]): string {
  return routes
    .map(
      (r) =>
        `${r.route}: ${r.tried > 0 && r.rate !== null ? `${Math.round(r.rate * 100)}%` : "—"} (${r.success}/${r.tried})`,
    )
    .join(" · ");
}

export function PilotConsoleClient() {
  const [refreshNonce, setRefreshNonce] = useState(0);
  const path =
    refreshNonce === 0
      ? "/api/v1/admin/pilot-metrics"
      : `/api/v1/admin/pilot-metrics?refresh=1&r=${refreshNonce}`;
  const { data, error } = useApi<PilotMetricsResponse>(path);

  return (
    <ConsoleFrame heading={C.pilotHeading}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-[70ch] font-body text-[15px] text-text">
          {C.pilotLead.replace("{minLessons}", String(data?.gateMinLessons ?? 300))}
        </p>
        <Button type="button" variant="secondary" onClick={() => setRefreshNonce((n) => n + 1)}>
          {C.pilotRefresh}
        </Button>
      </div>

      {data && (
        <p className="font-body text-[13px] text-text">
          {C.pilotUpdatedAt.replace("{time}", new Date(data.computedAt).toLocaleString())}
        </p>
      )}
      {error && (
        <p className="font-body text-[14px] font-bold text-rose" role="alert">
          {C.loadError}
        </p>
      )}
      {!error && !data && <p className="font-body text-[14px] text-text">{C.loading}</p>}

      {data && (
        <div className="space-y-6" data-testid="pilot-metrics-dashboard">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-[var(--radius-md)] border border-line bg-surface p-3">
              <p className="font-body text-[12px] font-semibold text-text">{C.pilotActiveWeek}</p>
              <p className="font-display text-[22px] font-bold text-ink">
                {data.basics.activeLearnersThisWeek}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-line bg-surface p-3">
              <p className="font-body text-[12px] font-semibold text-text">{C.pilotUnder13}</p>
              <p className="font-display text-[22px] font-bold text-ink">
                {data.basics.under13Learners}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-line bg-surface p-3">
              <p className="font-body text-[12px] font-semibold text-text">{C.pilotAge13Plus}</p>
              <p className="font-display text-[22px] font-bold text-ink">
                {data.basics.age13PlusLearners}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-line bg-surface p-3">
              <p className="font-body text-[12px] font-semibold text-text">
                {C.pilotSessionsPerLearner}
              </p>
              <p className="font-display text-[22px] font-bold text-ink">
                {data.basics.sessionsPerActiveLearner}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-line bg-surface p-3">
              <p className="font-body text-[12px] font-semibold text-text">
                {C.pilotLessonsFinished}
              </p>
              <p className="font-display text-[22px] font-bold text-ink">
                {data.basics.lessonsFinished}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-line bg-surface p-3">
              <p className="font-body text-[12px] font-semibold text-text">
                {C.pilotMedianMinutes}
              </p>
              <p className="font-display text-[22px] font-bold text-ink">
                {data.basics.medianSessionMinutes === null ? "—" : data.basics.medianSessionMinutes}
              </p>
            </div>
            <div className="rounded-[var(--radius-md)] border border-line bg-surface p-3">
              <p className="font-body text-[12px] font-semibold text-text">{C.pilotPwaShare}</p>
              <p className="font-display text-[22px] font-bold text-ink">
                {data.basics.installedAppSessionPct === null
                  ? "—"
                  : `${data.basics.installedAppSessionPct}%`}
              </p>
            </div>
            <Link
              href="/console/errors"
              prefetch={false}
              className="rounded-[var(--radius-md)] border border-line bg-surface p-3 hover:bg-surface-2 ui-focus-ring"
            >
              <p className="font-body text-[12px] font-semibold text-text">{C.pilotErrors24h}</p>
              <p className="font-display text-[22px] font-bold text-ink">
                {data.basics.errorsLast24Hours}
              </p>
            </Link>
            <Link
              href="/console/errors"
              prefetch={false}
              className="rounded-[var(--radius-md)] border border-line bg-surface p-3 hover:bg-surface-2 ui-focus-ring"
            >
              <p className="font-body text-[12px] font-semibold text-text">
                {C.pilotNewErrorGroupsToday}
              </p>
              <p className="font-display text-[22px] font-bold text-ink">
                {data.basics.newErrorGroupsToday}
              </p>
            </Link>
          </div>

          <section className="rounded-[var(--radius-md)] border border-line bg-surface p-4">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.pilotPwaFunnelHeading}</h2>
            <p className="mt-1 font-body text-[14px] text-text">
              {C.pilotPwaFunnel
                .replace("{shown}", String(data.basics.pwaInstallFunnel.shown))
                .replace("{accepted}", String(data.basics.pwaInstallFunnel.accepted))
                .replace("{dismissed}", String(data.basics.pwaInstallFunnel.dismissed))
                .replace("{installed}", String(data.basics.pwaInstallFunnel.installed))}
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.pilotSignupsHeading}</h2>
            {data.basics.signupsByDay.length === 0 ? (
              <p className="font-body text-[14px] text-text">{C.pilotSignupsNone}</p>
            ) : (
              <DataTable
                caption={C.pilotSignupsHeading}
                headers={[C.pilotSignupColDate, C.pilotSignupColTotal, C.pilotSignupColInvites]}
              >
                {data.basics.signupsByDay.map((day) => (
                  <tr key={day.date} className="border-t border-line">
                    <td className="px-3 py-2 font-semibold">{day.date}</td>
                    <td className="px-3 py-2">{day.total}</td>
                    <td className="px-3 py-2">{day.fromInvites}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.pilotInvitesHeading}</h2>
            {data.basics.inviteBatches.length === 0 ? (
              <p className="font-body text-[14px] text-text">{C.pilotInvitesNone}</p>
            ) : (
              <DataTable
                caption={C.pilotInvitesHeading}
                headers={[
                  C.pilotBatchColLabel,
                  C.pilotBatchColCreated,
                  C.pilotBatchColRedeemed,
                  C.pilotBatchColActive,
                  C.pilotBatchColExpired,
                  C.pilotBatchColRevoked,
                ]}
              >
                {data.basics.inviteBatches.map((batch) => (
                  <tr key={batch.label} className="border-t border-line">
                    <td className="px-3 py-2 font-semibold">{batch.label}</td>
                    <td className="px-3 py-2">{batch.created}</td>
                    <td className="px-3 py-2">{batch.redeemed}</td>
                    <td className="px-3 py-2">{batch.active}</td>
                    <td className="px-3 py-2">{batch.expired}</td>
                    <td className="px-3 py-2">{batch.revoked}</td>
                  </tr>
                ))}
              </DataTable>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="font-body text-[15px] font-bold text-ink">{C.pilotMethodHeading}</h2>
            <DataTable
              caption={C.pilotMethodHeading}
              headers={[
                C.pilotColType,
                C.pilotColLessons,
                C.pilotColGate,
                C.pilotColM1,
                C.pilotColM2,
                C.pilotColM3,
                C.pilotColM4,
                C.pilotColM5,
                C.pilotColM6,
              ]}
            >
              {data.methodByKnowledgeType.map((row) => (
                <tr key={row.knowledgeType} className="border-t border-line">
                  <td className="px-3 py-2 font-semibold">{row.knowledgeType}</td>
                  <td className="px-3 py-2">{row.conceptLessons}</td>
                  <td className="px-3 py-2">
                    {!row.gateEvaluated
                      ? C.pilotGateCollecting
                          .replace("{count}", String(row.conceptLessons))
                          .replace("{minLessons}", String(data.gateMinLessons))
                      : row.gateFlags.length > 0
                        ? row.gateFlags.join(", ")
                        : C.pilotGateOk
                            .replace("{count}", String(row.conceptLessons))
                            .replace("{minLessons}", String(data.gateMinLessons))}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatRate(row.m1MasteryInSession)}
                  </td>
                  <td className="px-3 py-2">{formatRoutes(row.m2SuccessAfterHelpByRoute)}</td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatRate(row.m3SevenDayReviewPass)}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatRate(row.m4RepeatMisconceptionAfterRefutation)}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatRate(row.m5AbandonedBeforeSolo)}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {row.knowledgeType === "skill" ? formatRate(row.m6SkillCheckInsAnswered) : "—"}
                  </td>
                </tr>
              ))}
            </DataTable>
          </section>
        </div>
      )}
    </ConsoleFrame>
  );
}
