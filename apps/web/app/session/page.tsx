"use client";

import { serverErrorText } from "@/components/common/server-error-text";
import React, { Suspense, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import type {
  LearningSessionDto,
  StartSessionResponse,
  StepDto,
  WorldMapResponse,
  WorldsHomeResponse,
} from "@gaps/contracts";
import type { ConceptId } from "@gaps/domain";
import { SessionEndedNotice } from "@/components/session/SessionEndedNotice";
import { StudentShell } from "@/components/common/StudentShell";
import { isStandaloneInstalled } from "@/lib/pwa/install";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Mascot } from "@/components/ui/Mascot";
import type { StatusType } from "@/components/ui/StatusIcon";

const SessionPlayer = dynamic(
  () => import("@/components/session/SessionPlayer").then((m) => m.SessionPlayer),
  { ssr: false },
);
const ConsentPendingScreen = dynamic(
  () => import("@/components/common/ConsentPendingScreen").then((m) => m.ConsentPendingScreen),
  { ssr: false },
);

function SessionContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionIdParam = searchParams.get("sessionId");
  const worldIdParam = searchParams.get("worldId");
  const conceptId = searchParams.get("conceptId") as ConceptId | null;
  const modeParam = (searchParams.get("mode") || "learn") as
    "learn" | "review" | "explore" | "diagnostic" | "quick_check" | "quest" | "boss";

  const [session, setSession] = useState<LearningSessionDto | null>(null);
  const [initialStep, setInitialStep] = useState<StepDto | null>(null);
  const [resolvedWorldId, setResolvedWorldId] = useState<string | null>(worldIdParam);
  const [initialStatuses, setInitialStatuses] = useState<Record<string, StatusType>>({});
  const [recommendedNextConceptId, setRecommendedNextConceptId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessionEnded, setSessionEnded] = useState(false);
  const [isConsentPending, setIsConsentPending] = useState(false);
  const [studentInfo, setStudentInfo] = useState<{
    displayName: string;
    sparksTotal: number;
  } | null>(null);
  const [sparksEarnedLive, setSparksEarnedLive] = useState(0);
  const loadedSessionIdRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function initSession() {
      // Avoid a loading flash / refetch when startLearningSession updates ?sessionId= via replaceState.
      if (sessionIdParam && loadedSessionIdRef.current === sessionIdParam) {
        return;
      }
      loadedSessionIdRef.current = null;
      setIsLoading(true);
      setError(null);
      let redirecting = false;

      try {
        const homeRes = await fetch("/api/v1/home");
        if (cancelled) return;

        if (homeRes.status === 401) {
          redirecting = true;
          router.push("/login");
          return;
        }

        let targetWorldId = worldIdParam ?? undefined;
        if (homeRes.ok) {
          const homeJson = (await homeRes.json()) as WorldsHomeResponse;
          if (homeJson.student.onboardedAt === null) {
            redirecting = true;
            router.replace("/welcome");
            return;
          }
          if (homeJson.student) {
            setStudentInfo({
              displayName: homeJson.student.displayName,
              sparksTotal: homeJson.student.sparksTotal ?? 0,
            });
          }
          if (!targetWorldId) {
            targetWorldId =
              homeJson.continue?.worldId ??
              homeJson.worlds.find((w) => w.status === "active")?.id ??
              homeJson.worlds[0]?.id;
          }
          const matchingWorld = homeJson.worlds.find((w) => w.id === targetWorldId);
          if (matchingWorld?.next?.conceptId) {
            setRecommendedNextConceptId(matchingWorld.next.conceptId);
          } else if (homeJson.continue?.next?.conceptId) {
            setRecommendedNextConceptId(homeJson.continue.next.conceptId);
          }
        }
        setResolvedWorldId(targetWorldId ?? null);

        if (targetWorldId) {
          const mapRes = await fetch(`/api/v1/worlds/${encodeURIComponent(targetWorldId)}/map`);
          if (!cancelled && mapRes.ok) {
            const mapJson = (await mapRes.json()) as WorldMapResponse;
            const statusMap: Record<string, StatusType> = {};
            for (const n of mapJson.nodes) {
              statusMap[n.id] = n.status;
            }
            setInitialStatuses(statusMap);
          }
        }

        // Resume existing session by ID without abandoning in-progress steps (R6).
        if (sessionIdParam) {
          const res = await fetch(`/api/v1/sessions/${sessionIdParam}`);
          if (cancelled) return;

          if (res.status === 401) {
            router.push("/login");
            return;
          }

          if (res.status === 403) {
            const errData = await res.json().catch(() => ({}));
            if (errData.error?.code === "CONSENT_REQUIRED") {
              setIsConsentPending(true);
              setIsLoading(false);
              return;
            }
          }

          if (!res.ok) {
            const errData = await res.json().catch(() => ({}));
            throw new Error(serverErrorText(errData.error, "Could not resume learning session"));
          }

          const data = (await res.json()) as {
            session: LearningSessionDto;
            step: StepDto | null;
          };

          if (data.session.status !== "active" || !data.step) {
            // An old tab on an ended session: one friendly line and a way back Home.
            setSessionEnded(true);
            setIsLoading(false);
            return;
          }

          loadedSessionIdRef.current = data.session.id;
          setSession(data.session);
          setInitialStep(data.step);
          return;
        }

        const res = await fetch("/api/v1/sessions/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: modeParam,
            worldId: targetWorldId ?? undefined,
            conceptId: conceptId ?? undefined,
            budgetS: 900,
            startedFromPwa: isStandaloneInstalled(),
          }),
        });
        if (cancelled) return;

        if (res.status === 401) {
          router.push("/login");
          return;
        }

        if (res.status === 403) {
          const errData = await res.json().catch(() => ({}));
          if (errData.error?.code === "CONSENT_REQUIRED") {
            setIsConsentPending(true);
            setIsLoading(false);
            return;
          }
        }

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(serverErrorText(errData.error, "Could not start learning session"));
        }

        const data: StartSessionResponse = await res.json();
        if (cancelled) return;
        loadedSessionIdRef.current = data.session.id;
        setSession(data.session);
        setInitialStep(data.initialStep);

        if (typeof window !== "undefined") {
          const currentParams = new URLSearchParams(window.location.search);
          currentParams.set("mode", data.session.mode);
          currentParams.set("sessionId", data.session.id);
          window.history.replaceState(null, "", `/session?${currentParams.toString()}`);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Error starting session");
        }
      } finally {
        if (!cancelled && !redirecting) {
          setIsLoading(false);
        }
      }
    }

    initSession();
    return () => {
      cancelled = true;
    };
  }, [router, sessionIdParam, worldIdParam, conceptId, modeParam]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-ground paper flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="font-body text-[15px] font-semibold text-muted">Preparing your session…</p>
        </div>
      </div>
    );
  }

  if (isConsentPending) {
    return <ConsentPendingScreen />;
  }

  if (sessionEnded) {
    return (
      <StudentShell displayName={studentInfo?.displayName} sparksTotal={studentInfo?.sparksTotal}>
        <main className="flex-1 flex items-center justify-center p-4">
          <SessionEndedNotice />
        </main>
      </StudentShell>
    );
  }

  if (error || !session || !initialStep) {
    return (
      <StudentShell displayName={studentInfo?.displayName} sparksTotal={studentInfo?.sparksTotal}>
        <main className="flex-1 flex items-center justify-center p-4">
          <Card tone="surface" padding="lg" className="max-w-md w-full text-center space-y-4">
            <div className="mx-auto w-20 h-20 rounded-full bg-tangerine-soft flex items-center justify-center">
              <Mascot mood="thinking" size={64} />
            </div>
            <p className="font-body text-[16px] font-semibold text-ink leading-relaxed">
              {error || "Unable to start session"}
            </p>
            <Button
              variant="primary"
              size="md"
              onClick={() => router.push("/home")}
              className="w-full"
            >
              Return to Dashboard
            </Button>
          </Card>
        </main>
      </StudentShell>
    );
  }

  return (
    <StudentShell
      displayName={studentInfo?.displayName}
      sparksTotal={(studentInfo?.sparksTotal ?? 0) + sparksEarnedLive}
      hideShellBars
    >
      <main className="flex-1 min-h-0 flex flex-col w-full">
        <SessionPlayer
          session={session}
          initialStep={initialStep}
          initialConceptStatuses={initialStatuses}
          recommendedNextConceptId={recommendedNextConceptId}
          onSparksAwarded={(awarded) => setSparksEarnedLive((prev) => prev + awarded)}
          onSessionComplete={() => router.push(session.mode === "boss" ? "/play" : "/home")}
          onExit={() => router.push(session.mode === "boss" ? "/play" : "/home")}
          onPracticeConcept={(cid) => {
            const wid = session.worldId ?? resolvedWorldId;
            const wp = wid ? `worldId=${encodeURIComponent(wid)}&` : "";
            router.push(`/session?${wp}conceptId=${encodeURIComponent(cid)}&mode=learn`);
          }}
        />
      </main>
    </StudentShell>
  );
}

export default function SessionPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-ground paper flex items-center justify-center p-4">
          <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto" />
        </div>
      }
    >
      <SessionContent />
    </Suspense>
  );
}
