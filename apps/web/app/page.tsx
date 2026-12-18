import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Card } from "@/components/ui/Card";
import { Sprinkles } from "@/components/ui/Sprinkles";
import messages from "@/messages/en.json";
import { verifySessionToken } from "@/server/auth/session";

export const dynamic = "force-dynamic";

export default async function LandingPage() {
  const token = (await cookies()).get("gaps_session")?.value;
  if (token) {
    const principal = await verifySessionToken(token);
    if (principal?.role === "student") {
      redirect("/home");
    }
  }

  return (
    <main className="paper min-h-screen flex flex-col items-center justify-center bg-ground px-4 py-8">
      <div className="w-full max-w-xl space-y-6">
        <Card
          tone="hero"
          padding="none"
          className="relative overflow-hidden p-6 sm:p-8 space-y-6"
          data-testid="landing-hero"
        >
          <Sprinkles />
          <div className="relative z-10 flex items-start justify-between gap-4">
            <div className="space-y-3">
              <span className="inline-flex items-center rounded-full bg-surface px-3 py-1 font-body text-xs font-bold text-primary-deep border border-line">
                {messages.appName}
              </span>
              <h1 className="font-display font-bold text-[30px] sm:text-[38px] leading-[1.08] text-ink">
                {messages.landing.title}
              </h1>
            </div>
            <div className="shrink-0">
              <BrandLogo size={68} alt="" priority />
            </div>
          </div>

          <div className="relative z-10 space-y-2 font-body text-[16px] leading-relaxed text-text">
            <p>{messages.landing.line1}</p>
            <p>{messages.landing.line2}</p>
          </div>

          <div className="relative z-10 flex flex-col sm:flex-row gap-3 pt-1">
            <Link
              href="/signup"
              className="bg-primary text-surface ui-btn-primary ui-focus-ring inline-flex min-h-[52px] items-center justify-center rounded-[var(--radius-md)] px-6 py-3 font-body text-[17px] font-bold"
              data-testid="landing-start-btn"
            >
              {messages.landing.startCta}
            </Link>
            <Link
              href="/login"
              className="bg-surface border-2 border-primary text-primary hover:bg-primary-soft ui-focus-ring inline-flex min-h-[52px] items-center justify-center rounded-[var(--radius-md)] px-6 py-3 font-body text-[16px] font-bold transition-colors"
              data-testid="landing-signin-btn"
            >
              {messages.landing.signInCta}
            </Link>
          </div>
        </Card>

        <footer className="flex flex-wrap items-center justify-center gap-3 font-body text-[14px] font-semibold text-muted">
          <Link
            href="/privacy"
            className="ui-focus-ring inline-flex min-h-[44px] items-center px-2 rounded-[6px] underline hover:text-primary"
          >
            {messages.legal.privacyLink}
          </Link>
          <Link
            href="/terms"
            className="ui-focus-ring inline-flex min-h-[44px] items-center px-2 rounded-[6px] underline hover:text-primary"
          >
            {messages.legal.termsLink}
          </Link>
        </footer>
      </div>
    </main>
  );
}
