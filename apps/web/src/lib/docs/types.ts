/** Nội dung trang Docs: dữ liệu thuần, mỗi ngôn ngữ một file (en.ts, vi.ts) cùng cấu trúc. */
export type DocSlug =
  | "introduction"
  | "quick-start"
  | "apify-token"
  | "gemini-api-key"
  | "connect-keys"
  | "process-settings"
  | "credits-and-pricing"
  | "storage"
  | "faq"
  | "disclaimer";

export type DocGroup = "overview" | "setup" | "using" | "billing" | "help";

export interface DocLink {
  label: string;
  href: string;
  primary?: boolean;
}

export type DocBlock =
  | { kind: "p"; text: string }
  | { kind: "note"; title: string; text: string }
  | { kind: "steps"; items: { title: string; text: string; shot?: string }[] }
  /** Hàng đầu tiên của mỗi ô: tiêu đề in đậm; "\n" tách dòng phụ. */
  | { kind: "table"; cols: 2 | 3; rows: string[][] }
  | { kind: "links"; items: DocLink[] }
  | { kind: "chips"; items: string[] }
  | { kind: "qa"; items: { q: string; a: string }[] };

export interface DocSection {
  id: string;
  eyebrow?: string;
  title: string;
  /** Tên ngắn trong "On this page" (mặc định = title). */
  toc?: string;
  blocks: DocBlock[];
}

export interface DocPage {
  slug: DocSlug;
  group: DocGroup;
  nav: string;
  title: string;
  lead: string;
  video?: { label: string; length: string };
  sections: DocSection[];
  help?: boolean;
}

export const DOC_ORDER: DocSlug[] = [
  "introduction",
  "quick-start",
  "apify-token",
  "gemini-api-key",
  "connect-keys",
  "process-settings",
  "credits-and-pricing",
  "storage",
  "faq",
  "disclaimer",
];
