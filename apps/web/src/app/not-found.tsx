import Link from "next/link";
import { GoBackButton } from "@/components/GoBackButton";
import { LinkBrokenIcon, SmallArrowRightIcon } from "@/components/icons";
import { dictFor } from "@/i18n/dict";
import { getLocale } from "@/i18n/server";

/** Trang 404 (thiết kế: Figma → "404 — Page not found (MVP)"). */
export default async function NotFound() {
  const t = dictFor(await getLocale()).notFound;
  return (
    <section className="nf">
      <div className="nf__art" aria-hidden>
        <span>4</span>
        <span className="nf__ring">
          <LinkBrokenIcon />
        </span>
        <span>4</span>
      </div>
      <span className="nf__badge">{t.badge}</span>
      <h1 className="nf__title">{t.title}</h1>
      <p className="nf__body">{t.body}</p>
      <div className="nf__actions">
        <Link href="/" className="btn btn--primary">
          {t.home}
        </Link>
        <GoBackButton label={t.back} />
      </div>
      <nav className="nf__links">
        {t.links.map((l) => (
          <Link key={l.href} href={l.href} className="nf__link">
            <span className="nf__link-title">
              {l.title}
              <SmallArrowRightIcon />
            </span>
            <span className="nf__link-desc">{l.desc}</span>
          </Link>
        ))}
      </nav>
    </section>
  );
}
