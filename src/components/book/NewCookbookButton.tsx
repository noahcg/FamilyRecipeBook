"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Plus } from "lucide-react";
import { Button, type ButtonVariant } from "@/components/ui";
import { checkCookbookCreation } from "@/lib/actions/books";
import { CookbookLimitDialog } from "./CookbookLimitDialog";

export function NewCookbookButton({ children = "New Cookbook", className, variant, onNavigate }: {
  children?: React.ReactNode;
  className?: string;
  variant?: ButtonVariant;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const checking = useRef(false);
  const [loading, setLoading] = useState(false);
  const [showLimit, setShowLimit] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeLimit = useCallback(() => setShowLimit(false), []);
  const trigger = useRef<HTMLButtonElement>(null);

  async function handleClick() {
    if (checking.current || showLimit) return;
    checking.current = true;
    setLoading(true);
    setError(null);
    try {
      const result = await checkCookbookCreation();
      if (result.success) {
        onNavigate?.();
        router.push("/onboarding/create-book");
      } else if (result.code === "COOKBOOK_LIMIT_REACHED") {
        setShowLimit(true);
      } else {
        setError(result.error);
      }
    } catch {
      setError("We couldn’t check whether you can create a cookbook. Please try again.");
    } finally {
      checking.current = false;
      setLoading(false);
    }
  }

  return (
    <>
      <Button
        ref={trigger}
        type="button"
        variant={variant}
        className={className}
        aria-busy={loading || undefined}
        aria-disabled={loading || undefined}
        onClick={() => {
          trigger.current?.focus();
          void handleClick();
        }}
      >
        {loading
          ? <LoaderCircle size={18} aria-hidden="true" className="motion-safe:animate-spin" />
          : <Plus size={18} aria-hidden="true" />}
        {children}
      </Button>
      {error && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}
      <CookbookLimitDialog open={showLimit} onClose={closeLimit} />
    </>
  );
}
