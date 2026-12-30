import { Card } from "@/components/ui";

export default function SetupLoading() {
  return (
    <main role="status" className="app-paper-bg min-h-dvh px-5 py-12">
      <Card className="mx-auto max-w-lg"><p className="font-bold text-green-deep">Loading Home Cooked…</p></Card>
    </main>
  );
}
