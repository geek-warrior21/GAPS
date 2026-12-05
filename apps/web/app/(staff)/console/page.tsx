import Link from "next/link";
import { ConsoleFrame } from "@/components/console/ConsoleUi";
import consoleMessages from "@/messages/en.console.json";
import { requirePageRole } from "@/server/auth/page-gate";

export const dynamic = "force-dynamic";

const C = consoleMessages.console;

/** Pilot Console home (staff only): where staff land after signing in. */
export default async function ConsoleHomePage() {
  await requirePageRole(["staff_admin"]);
  const sections = [
    ["/console/plans", C.homePlans],
    ["/console/packs", C.homePacks],
    ["/console/intel", C.homeIntel],
    ["/console/components", C.homeComponents],
    ["/console/classes", C.homeClasses],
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
    </ConsoleFrame>
  );
}
