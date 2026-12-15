import Link from "next/link";
import type { Dict } from "@/i18n/en";
import { DOC_ORDER, type DocBlock, type DocGroup, type DocPage } from "@/lib/docs/types";
import { PlayIcon } from "./icons";

const GROUPS: DocGroup[] = ["overview", "setup", "using", "billing", "help"];

/** Trang Docs (server component): sidebar, bài viết, "On this page". */
export function DocsPage({ page, pages, t }: { page: DocPage; pages: DocPage[]; t: Dict }) {
  const bySlug = new Map(pages.map((p) => [p.slug, p]));
  return (
    <div className="docs">
      <aside className="docs__side">
        <span className="docs__eyebrow">{t.docs.section}</span>
        <p className="docs__title">{t.docs.title}</p>
        <p className="docs__sub">{t.docs.subtitle}</p>
        <nav className="docs__nav" aria-label={t.docs.title}>
          {GROUPS.map((g) => {
            const items = DOC_ORDER.map((s) => bySlug.get(s)!).filter((p) => p && p.group === g);
            if (!items.length) return null;
            return (
              <div key={g} className="docs__group">
                <span className="docs__group-title">{t.docs.groups[g]}</span>
                {items.map((p) => (
                  <Link
                    key={p.slug}
                    href={`/docs/${p.slug}`}
                    className={`docs__item${p.slug === page.slug ? " is-active" : ""}`}
                    aria-current={p.slug === page.slug ? "page" : undefined}
                  >
                    {p.nav}
                  </Link>
                ))}
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="docs__content">
        <article className="article">
          <nav className="crumbs" aria-label="Breadcrumb">
            <Link href="/docs">{t.docs.docs}</Link>
            <span>/</span>
            <span className="crumbs__current">{page.nav}</span>
          </nav>
          <h1 className="article__h1">{page.title}</h1>
          <p className="article__lead">{page.lead}</p>
          {page.video && (
            <div className="video-ph" role="img" aria-label={page.video.label}>
              <PlayIcon size={28} />
              <span>{page.video.label}</span>
              <small>{page.video.length}</small>
            </div>
          )}
          <div className="article__divider" />
          {page.sections.map((s) => (
            <section key={s.id} id={s.id} className="article__section">
              {s.eyebrow && <span className="article__eyebrow">{s.eyebrow}</span>}
              <h2 className="article__h2">{s.title}</h2>
              {s.blocks.map((b, i) => (
                <Block key={i} block={b} />
              ))}
            </section>
          ))}
          {page.help && (
            <div className="help-box">
              <div>
                <b>{t.docs.needHelp}</b>
                <p>{t.docs.needHelpBody}</p>
              </div>
              <a className="btn" href="mailto:support@acme.vn">
                {t.docs.talk}
              </a>
            </div>
          )}
        </article>

        <aside className="toc" aria-label={t.docs.onThisPage}>
          <p className="toc__title">{t.docs.onThisPage}</p>
          {page.sections.map((s) => (
            <a key={s.id} href={`#${s.id}`}>
              {s.toc ?? s.title}
            </a>
          ))}
        </aside>
      </div>
    </div>
  );
}

function Block({ block }: { block: DocBlock }) {
  switch (block.kind) {
    case "p":
      return <p className="article__p">{block.text}</p>;
    case "note":
      return (
        <div className="note-box">
          <b>{block.title}</b>
          <p>{block.text}</p>
        </div>
      );
    case "steps":
      return (
        <ol className="steps-list">
          {block.items.map((s, i) => (
            <li key={i} className="step-item">
              <span className="step-item__n">{i + 1}</span>
              <div className="step-item__body">
                <p className="step-item__title">{s.title}</p>
                <p className="step-item__text">{s.text}</p>
                {s.shot && <div className="shot-ph">{s.shot}</div>}
              </div>
            </li>
          ))}
        </ol>
      );
    case "table":
      return (
        <div className={`price-table${block.cols === 3 ? " price-table--3" : ""}`}>
          {block.rows.map((row, i) => (
            <div key={i} className="price-table__row">
              {row.map((cell, k) => {
                const [main, sub] = cell.split("\n");
                return k === 0 ? (
                  <span key={k}>
                    <b>{main}</b>
                    {sub && (
                      <>
                        <br />
                        {sub}
                      </>
                    )}
                  </span>
                ) : (
                  <span key={k}>{cell}</span>
                );
              })}
            </div>
          ))}
        </div>
      );
    case "links":
      return (
        <div className="links-row">
          {block.items.map((l) => (
            <Link key={l.href} href={l.href} className={`btn${l.primary ? " btn--primary" : ""}`}>
              {l.label}
            </Link>
          ))}
        </div>
      );
    case "chips":
      return (
        <div className="chips-row">
          {block.items.map((c) => (
            <span key={c} className="chip">
              {c}
            </span>
          ))}
        </div>
      );
    case "figure":
      return (
        <figure className="doc-fig">
          <a href={block.src} target="_blank" rel="noreferrer" className="doc-fig__img">
            {/* ảnh tĩnh trong public/: không cần next/image */}
            <img src={block.src} alt={block.alt} loading="lazy" width={1280} height={860} />
          </a>
          <figcaption>
            <span className="doc-fig__caption">{block.caption}</span>
            {block.marks && (
              <ol className="doc-fig__marks">
                {block.marks.map((m, i) => (
                  <li key={i}>
                    <b>{i + 1}</b>
                    <span>{m}</span>
                  </li>
                ))}
              </ol>
            )}
          </figcaption>
        </figure>
      );
    case "qa":
      return (
        <div className="steps-list">
          {block.items.map((x) => (
            <div key={x.q} className="note-box" style={{ marginTop: 0 }}>
              <b>{x.q}</b>
              <p>{x.a}</p>
            </div>
          ))}
        </div>
      );
  }
}
