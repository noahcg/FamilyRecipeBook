"use client";

import Link from "next/link";
import { Button, Card } from "@/components/ui";

export default function SetupError({ retry }: { retry: () => void }) {
  return (
    <main className="app-paper-bg min-h-dvh px-5 py-12">
      <Card className="mx-auto max-w-lg">
        <h1 className="font-display text-2xl font-bold text-green-deep">We couldn’t load this step</h1>
        <p role="alert" className="my-4 text-sm text-ink-muted">Check your connection and try again. Your saved progress will be here.</p>
        <Button type="button" onClick={retry}>Try again</Button>
        <Link href="/app" className="ml-4 inline-flex min-h-11 items-center font-bold text-green-deep underline">Open Home Cooked</Link>
      </Card>
    </main>
  );
}
