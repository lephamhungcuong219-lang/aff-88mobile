import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocsPage } from "@/components/DocsPage";
import { dictFor } from "@/i18n/dict";
import { getLocale } from "@/i18n/server";
import { docFor, docsFor } from "@/lib/docs";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const locale = await getLocale();
  const page = docFor(locale, slug);
  return { title: page ? `${page.title} · ${dictFor(locale).docs.title}` : undefined };
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const locale = await getLocale();
  const page = docFor(locale, slug);
  if (!page) notFound();
  return <DocsPage page={page} pages={docsFor(locale)} t={dictFor(locale)} />;
}
