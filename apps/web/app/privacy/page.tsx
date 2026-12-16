import Link from "next/link";
import { readLegalVersions } from "@gaps/contracts";
import messages from "@/messages/en.json";

export const dynamic = "force-dynamic";

const L = messages.legal;

export default function PrivacyPage() {
  const { privacyVersion } = readLegalVersions();
  const contactEmail = process.env.PRIVACY_CONTACT_EMAIL?.trim() || "";
  const sections: ReadonlyArray<{ readonly heading: string; readonly body: string }> = [
    { heading: L.privacyWhoCanUseHeading, body: L.privacyWhoCanUseBody },
    { heading: L.privacyCollectHeading, body: L.privacyCollectBody },
    { heading: L.privacyWhyHeading, body: L.privacyWhyBody },
    { heading: L.privacyWhereHeading, body: L.privacyWhereBody },
    { heading: L.privacyWhoHeading, body: L.privacyWhoBody },
    { heading: L.privacyAiHeading, body: L.privacyAiBody },
    { heading: L.privacyKeepHeading, body: L.privacyKeepBody },
    { heading: L.privacyDeleteHeading, body: L.privacyDeleteBody },
    {
      heading: L.privacyContactHeading,
      body: contactEmail
        ? L.privacyContactBody.replace("{email}", contactEmail)
        : L.privacyContactFallback,
    },
  ];

  return (
    <main className="min-h-screen bg-ground paper px-4 py-8">
      <div className="mx-auto w-full max-w-2xl space-y-6">
        <header className="space-y-2">
          <p className="font-body text-[13px] font-bold uppercase tracking-wide text-muted">
            {L.versionLabel.replace("{version}", privacyVersion)}
          </p>
          <h1 className="font-display text-[30px] font-bold leading-tight text-ink">
            {L.privacyTitle}
          </h1>
          <p className="font-body text-[16px] leading-relaxed text-text">{L.privacyLead}</p>
        </header>

        <div className="space-y-5 rounded-[24px] bg-surface p-6 shadow-[0_2px_0_var(--line),0_16px_40px_var(--card-shadow)]">
          {sections.map((section) => (
            <section key={section.heading} className="space-y-1.5">
              <h2 className="font-display text-[19px] font-bold text-ink">{section.heading}</h2>
              <p className="font-body text-[15px] leading-relaxed text-text">{section.body}</p>
            </section>
          ))}
        </div>

        <footer className="flex flex-wrap items-center gap-4 font-body text-[15px] font-bold text-primary">
          <Link href="/terms" className="ui-focus-ring rounded-[6px] underline">
            {L.termsLink}
          </Link>
          <Link href="/signup" className="ui-focus-ring rounded-[6px] underline">
            {L.backToSignup}
          </Link>
          <Link href="/home" className="ui-focus-ring rounded-[6px] underline">
            {L.backToHome}
          </Link>
        </footer>
      </div>
    </main>
  );
}
