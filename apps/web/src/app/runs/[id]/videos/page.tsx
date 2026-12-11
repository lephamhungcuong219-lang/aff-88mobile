import { notFound } from "next/navigation";
import { ResultsPage } from "@/components/ResultsPage";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const runId = Number(id);
  if (!Number.isSafeInteger(runId) || runId <= 0) notFound();
  return <ResultsPage />;
}
