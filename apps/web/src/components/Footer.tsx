"use client";

import Link from "next/link";
import { useT } from "@/i18n/client";

export function Footer() {
  const t = useT();
  return (
    <footer className="ftr">
      <Link href="/" className="ftr__brand">
        acme.
      </Link>
      <nav className="ftr__links">
        <Link href="/docs">{t.footer.docs}</Link>
        <Link href="/docs">{t.footer.about}</Link>
        <a href="mailto:support@acme.vn">{t.footer.contact}</a>
      </nav>
      <div className="ftr__legal">{t.footer.copyright}</div>
    </footer>
  );
}
