import Link from "next/link";
import { ConsoleFrame, DataTable } from "@/components/console/ConsoleUi";
import consoleMessages from "@/messages/en.console.json";
import { getDb } from "@gaps/db";
import { requirePageRole } from "@/server/auth/page-gate";
import { listUndemonstrableConcepts, type ItemSource } from "@/server/worlds/item-supply";

export const dynamic = "force-dynamic";

const C = consoleMessages.console;

const SOURCE_LABEL: Record<ItemSource, string> = {
  templates: C.sourceTemplates,
  bank: C.sourceBank,
  lesson: C.sourceLesson,
  pack: C.sourcePack,
  none: C.sourceNone,
};

/** Pilot Console home (staff only): where staff land after signing in. */
export default async function ConsoleHomePage() {
  await requirePageRole(["staff_admin"]);
  const undemonstrable = await listUndemonstrableConcepts(getDb());
  const sections = [
    ["/console/plans", C.homePlans],
    ["/console/packs", C.homePacks],
    ["/console/intel", C.homeIntel],
    ["/console/components", C.homeComponents],
    ["/console/classes", C.homeClasses],
    ["/console/invites", C.homeInvites],
    ["/console/review", C.homeReview],
    ["/console/library", C.homeLibrary],
    ["/console/catalog", C.homeCatalog],
    ["/console/feedback", C.homeFeedback],
    ["/console/errors", C.homeErrors],
    ["/console/pilot", C.homePilot],
    ["/console/staff", C.homeStaff],
  ] as const;
  return (
    <ConsoleFrame heading={C.homeHeading}>
      <p className="font-body text-[15px] text-text">{C.homeLead}</p>
      <ul className="grid gap-3 sm:grid-cols-2" data-testid="console-home">
        {sections.map(([href, label]) => (
          <li key={href}>
            <Link
              href={href}
              prefetch={false}
              className="flex min-h-[56px] items-center rounded-[var(--radius-md)] border border-line bg-surface px-4 py-3 font-body text-[15px] font-semibold text-ink ui-focus-ring"
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
      <section className="space-y-2" data-testid="console-undemonstrable">
        <h2 className="font-body text-[15px] font-bold text-ink">{C.undemonstrableHeading}</h2>
        <p className="font-body text-[14px] text-text">{C.undemonstrableLead}</p>
        {undemonstrable.length === 0 ? (
          <p className="font-body text-[14px] text-ink">{C.undemonstrableNone}</p>
        ) : (
          <>
            <p className="font-body text-[14px] font-semibold text-ink">
              {C.undemonstrableCount.replace("{count}", String(undemonstrable.length))}
            </p>
            <DataTable
              caption={C.undemonstrableHeading}
              headers={[C.colConcept, C.colCourse, C.colSource, C.colServable, C.colE1]}
            >
              {undemonstrable.map((u) => (
                <tr key={u.conceptId} className="border-t border-line align-top">
                  <td className="px-3 py-2">{u.title}</td>
                  <td className="px-3 py-2">{u.courseTitle}</td>
                  <td className="px-3 py-2">{SOURCE_LABEL[u.source]}</td>
                  <td className="px-3 py-2">{u.servableItems ?? ""}</td>
                  <td className="px-3 py-2">{u.e1Items ?? ""}</td>
                </tr>
              ))}
            </DataTable>
          </>
        )}
      </section>
    </ConsoleFrame>
  );
}
