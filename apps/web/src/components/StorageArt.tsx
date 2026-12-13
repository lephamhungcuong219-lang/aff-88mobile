import type { StoragePlanId } from "@media/shared";

/**
 * Hình minh hoạ cho từng gói dung lượng, đặt theo các giai đoạn yêu đương:
 * Chóng phai (trái tim nứt, cánh hoa rơi), Mặn nồng (hai trái tim bốc lửa), Gắn bó (đôi nhẫn cưới lấp lánh).
 */
export function StorageArt({ plan }: { plan: StoragePlanId }) {
  if (plan === "1gb") return <Fling />;
  if (plan === "3gb") return <Steady />;
  return <Committed />;
}

const box = { width: "100%", height: "100%", viewBox: "0 0 160 96", fill: "none", "aria-hidden": true } as const;

function Sparkle({ x, y, r, color }: { x: number; y: number; r: number; color: string }) {
  return <path d={`M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z`} fill={color} />;
}

/** Chóng phai: trái tim nứt đôi, nghiêng, vài cánh hoa rơi và một chiếc đồng hồ cát. */
function Fling() {
  const heart = "M0 -14C-6 -26 -26 -24 -26 -8C-26 6 -10 16 0 26C10 16 26 6 26 -8C26 -24 6 -26 0 -14Z";
  return (
    <svg {...box}>
      <ellipse cx="80" cy="84" rx="34" ry="4" fill="#fbcfe8" opacity="0.7" />
      {/* nửa trái và nửa phải tách nhau theo đường nứt */}
      <g transform="translate(76 48) rotate(-10)">
        <clipPath id="fling-l">
          <path d="M-40 -40H0L-5 -6L4 4L-4 14L0 40H-40Z" />
        </clipPath>
        <path d={heart} fill="#f472b6" clipPath="url(#fling-l)" />
      </g>
      <g transform="translate(84 50) rotate(8)">
        <clipPath id="fling-r">
          <path d="M40 -40H0L-5 -6L4 4L-4 14L0 40H40Z" />
        </clipPath>
        <path d={heart} fill="#ec4899" clipPath="url(#fling-r)" />
      </g>
      <path d="M68 36Q71 34 72 31" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
      {/* cánh hoa rơi */}
      <path d="M30 30C34 24 42 26 40 32C38 37 31 36 30 30Z" fill="#f9a8d4" />
      <path d="M120 22C126 19 131 25 127 29C123 33 118 27 120 22Z" fill="#fbcfe8" />
      <path d="M128 60C133 58 137 63 133 66C129 69 125 64 128 60Z" fill="#f9a8d4" />
      <path d="M24 62C27 58 33 61 31 65C29 68 24 66 24 62Z" fill="#fbcfe8" />
      {/* đồng hồ cát: 30 ngày trôi qua nhanh */}
      <g transform="translate(122 72)">
        <path d="M-6 -10H6M-6 10H6M-5 -10C-5 -3 5 3 5 10M5 -10C5 -3 -5 3 -5 10" stroke="#be185d" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M-3 7L0 4L3 7Z" fill="#be185d" />
      </g>
    </svg>
  );
}

/** Mặn nồng: hai trái tim chụm vào nhau, có ngọn lửa và tia lấp lánh. */
function Steady() {
  const heart = "M0 -12C-5 -22 -22 -20 -22 -7C-22 5 -9 14 0 22C9 14 22 5 22 -7C22 -20 5 -22 0 -12Z";
  return (
    <svg {...box}>
      <ellipse cx="80" cy="84" rx="40" ry="4" fill="#fed7aa" opacity="0.7" />
      {/* ngọn lửa phía sau */}
      <path d="M80 8C88 20 100 24 98 42C97 54 88 62 80 62C72 62 63 54 62 42C60 24 72 20 80 8Z" fill="#fdba74" />
      <path d="M80 24C85 32 91 36 90 46C89 53 85 57 80 57C75 57 71 53 70 46C69 36 75 32 80 24Z" fill="#fb923c" />
      <g transform="translate(64 54) rotate(-14)">
        <path d={heart} fill="#ef4444" />
        <path d="M-12 -12Q-15 -8 -14 -4" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity="0.6" />
      </g>
      <g transform="translate(96 54) rotate(14)">
        <path d={heart} fill="#f97316" />
        <path d="M-12 -12Q-15 -8 -14 -4" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity="0.6" />
      </g>
      <Sparkle x={34} y={28} r={6} color="#fb923c" />
      <Sparkle x={128} y={22} r={5} color="#f97316" />
      <Sparkle x={130} y={64} r={4} color="#fdba74" />
      <Sparkle x={28} y={66} r={4} color="#fdba74" />
    </svg>
  );
}

/** Gắn bó: đôi nhẫn lồng vào nhau, viên kim cương và tia lấp lánh. */
function Committed() {
  return (
    <svg {...box}>
      <ellipse cx="80" cy="84" rx="40" ry="4" fill="#bfdbfe" opacity="0.7" />
      <circle cx="68" cy="54" r="20" stroke="#f5b301" strokeWidth="7" />
      <circle cx="92" cy="54" r="20" stroke="#fbbf24" strokeWidth="7" />
      {/* nửa trên nhẫn trái vẽ lại để hai nhẫn lồng vào nhau */}
      <path d="M85.5 37A20 20 0 0 1 88 54" stroke="#f5b301" strokeWidth="7" />
      <path d="M62 38A20 20 0 0 1 72 34.4" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" />
      {/* kim cương trên nhẫn phải */}
      <g transform="translate(92 30)">
        <path d="M-9 -4L-5 -10H5L9 -4L0 6Z" fill="#93c5fd" />
        <path d="M-9 -4H9M-5 -10L-2 -4L0 6M5 -10L2 -4L0 6" stroke="#3b82f6" strokeWidth="1" strokeLinejoin="round" />
      </g>
      <Sparkle x={112} y={18} r={6} color="#60a5fa" />
      <Sparkle x={34} y={26} r={5} color="#fbbf24" />
      <Sparkle x={128} y={60} r={4} color="#93c5fd" />
      <Sparkle x={30} y={64} r={4} color="#fcd34d" />
    </svg>
  );
}
