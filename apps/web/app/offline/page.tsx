"use client";

import React from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import pwaMessages from "@/messages/groups/pwa.json";

export default function OfflinePage() {
  return (
    <main className="paper flex min-h-screen flex-col items-center justify-center bg-ground px-4 py-8">
      <div className="w-full max-w-[420px]">
        <Card tone="surface" className="space-y-4 text-center">
          <div className="mx-auto flex justify-center">
            <BrandLogo size={64} alt="Gaps" />
          </div>
          <h1 className="font-display text-[24px] font-bold text-ink">
            {pwaMessages.offlineTitle}
          </h1>
          <p className="font-body text-[15px] text-text">{pwaMessages.offlineBody}</p>
          <Button type="button" onClick={() => window.location.reload()}>
            {pwaMessages.offlineRetry}
          </Button>
        </Card>
      </div>
    </main>
  );
}
