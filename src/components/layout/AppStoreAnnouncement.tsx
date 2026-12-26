"use client";

import { useState, useSyncExternalStore } from "react";
import Image from "next/image";
import { X } from "lucide-react";
import { Button } from "@/components/ui";

const dismissalKey = "home-cooked:ios-launch-dismissed";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  return () => window.removeEventListener("storage", onChange);
}

function isVisible() {
  try {
    return window.localStorage.getItem(dismissalKey) !== "1";
  } catch {
    return true;
  }
}

export function AppStoreAnnouncement() {
  const visible = useSyncExternalStore(subscribe, isVisible, () => false);
  const [dismissed, setDismissed] = useState(false);

  if (!visible || dismissed) return null;

  function dismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(dismissalKey, "1");
    } catch {
      // Dismiss the current notice even if browser storage is unavailable.
    }
  }

  return (
    <div className="px-4 pt-[calc(2rem+env(safe-area-inset-top,0px))] sm:px-6 sm:pt-4 lg:px-8">
      <aside
        aria-label="Home Cooked for iPhone"
        className="flex items-start gap-1 rounded-md border border-line-soft bg-green-pale py-2 pl-3 pr-1 sm:pl-4"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-1">
          <div>
            <p className="text-sm font-extrabold text-green-deep">Home Cooked is on iPhone</p>
            <p className="text-sm text-ink-muted">Use the same account to bring your cookbooks with you.</p>
          </div>
          <a
            href="https://apps.apple.com/app/id6846442669"
            aria-label="Download Home Cooked on the App Store"
            className="inline-flex min-h-11 shrink-0 items-center rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-deep"
          >
            <Image src="/images/download-on-the-app-store.svg" alt="Download on the App Store" width={120} height={40} unoptimized />
          </a>
        </div>
        <Button
          type="button"
          variant="ghost"
          aria-label="Dismiss the App Store announcement"
          className="size-12 shrink-0 !p-0"
          onClick={dismiss}
        >
          <X size={19} aria-hidden="true" />
        </Button>
      </aside>
    </div>
  );
}
