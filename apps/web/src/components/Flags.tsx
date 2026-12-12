import { useId } from "react";
import type { Locale } from "@/i18n/locale";

/** Cờ nhỏ cho công tắc ngôn ngữ (SVG: emoji cờ không hiện trên Windows). */
export function LocaleFlag({ locale, className }: { locale: Locale; className?: string }) {
  return locale === "vi" ? <VietnamFlag className={className} /> : <UkUsFlag className={className} />;
}

function VietnamFlag({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 30 20" aria-hidden="true">
      <rect width="30" height="20" fill="#DA251D" />
      <polygon
        fill="#FFCD00"
        points="15,4 16.41,8.06 20.71,8.15 17.28,10.74 18.53,14.85 15,12.4 11.47,14.85 12.72,10.74 9.29,8.15 13.59,8.06"
      />
    </svg>
  );
}

/** Tiếng Anh: cờ Anh (nửa trên trái) và cờ Mỹ (nửa dưới phải), chia chéo. */
function UkUsFlag({ className }: { className?: string }) {
  const id = useId();
  const uk = `${id}-uk`;
  const us = `${id}-us`;
  const stripe = 20 / 13;
  return (
    <svg className={className} viewBox="0 0 30 20" aria-hidden="true">
      <defs>
        <clipPath id={uk}>
          <polygon points="0,0 30,0 0,20" />
        </clipPath>
        <clipPath id={us}>
          <polygon points="30,0 30,20 0,20" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${uk})`}>
        <rect width="30" height="20" fill="#012169" />
        <path d="M0,0 L30,20 M30,0 L0,20" stroke="#fff" strokeWidth="4" />
        <path d="M0,0 L30,20 M30,0 L0,20" stroke="#C8102E" strokeWidth="1.5" />
        <path d="M15,0 V20 M0,10 H30" stroke="#fff" strokeWidth="6" />
        <path d="M15,0 V20 M0,10 H30" stroke="#C8102E" strokeWidth="3.5" />
      </g>
      <g clipPath={`url(#${us})`}>
        <rect width="30" height="20" fill="#fff" />
        {Array.from({ length: 7 }, (_, k) => (
          <rect key={k} y={2 * k * stripe} width="30" height={stripe} fill="#B22234" />
        ))}
        <rect width="12" height={7 * stripe} fill="#3C3B6E" />
      </g>
      <path d="M30,0 L0,20" stroke="rgba(16,24,40,0.25)" strokeWidth="0.6" />
    </svg>
  );
}
