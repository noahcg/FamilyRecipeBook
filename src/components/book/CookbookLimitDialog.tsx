"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button, Dialog } from "@/components/ui";

export function CookbookLimitDialog({ open, onClose, beforeCheckout }: {
  open: boolean;
  onClose: () => void;
  beforeCheckout?: () => void;
}) {
  const descriptionId = useId();
  const requestRef = useRef<{ dismissed: boolean } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      requestRef.current = null;
      setLoading(false);
    }
    window.addEventListener("pageshow", restore);
    return () => {
      if (requestRef.current) requestRef.current.dismissed = true;
      window.removeEventListener("pageshow", restore);
    };
  }, []);

  const dismiss = useCallback(() => {
    if (requestRef.current) requestRef.current.dismissed = true;
    setError(null);
    onClose();
  }, [onClose]);

  async function upgrade() {
    if (requestRef.current) return;
    const request = { dismissed: false };
    requestRef.current = request;
    setLoading(true);
    setError(null);
    const retryMessage = "We couldn’t start checkout. Please try again.";
    let leavingForCheckout = false;
    try {
      const source = beforeCheckout ? "cookbook-draft" : "cookbook-limit";
      const response = await fetch(`/api/billing/checkout?source=${source}`, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const data = await response.json() as { url?: string; error?: string };
      if (request.dismissed) return;
      if (!response.ok || !data.url) {
        setError(response.status < 500 && data.error ? data.error : retryMessage);
        return;
      }
      beforeCheckout?.();
      window.location.assign(data.url);
      leavingForCheckout = true;
    } catch {
      if (!request.dismissed) setError(retryMessage);
    } finally {
      if (!leavingForCheckout) {
        requestRef.current = null;
        setLoading(false);
      }
    }
  }

  return (
    <Dialog open={open} onClose={dismiss} title="Create another family cookbook" ariaDescribedBy={descriptionId}>
      <p id={descriptionId} className="text-sm leading-relaxed text-ink-muted">
        Your Free plan includes one cookbook. Upgrade to Plus for unlimited cookbooks.
      </p>
      {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
      <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={dismiss}>Cancel</Button>
        <Button type="button" loading={loading} onClick={upgrade}>Upgrade to Plus</Button>
      </div>
    </Dialog>
  );
}
