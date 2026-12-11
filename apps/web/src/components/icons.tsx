/**
 * Icon xuất nguyên văn từ Figma (file acme, trang MVP) bằng exportAsync SVG. Chỉ đổi màu nét cố định
 * thành `currentColor` ở các icon bước (màu đổi theo trạng thái) để CSS điều khiển.
 */
import type { StepKey } from "@media/shared";

export function WalletIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
      <path d="M3.20833 3.5H10.7917C11.5971 3.5 12.25 4.15292 12.25 4.95833V9.625C12.25 10.4304 11.5971 11.0833 10.7917 11.0833H3.20833C2.40292 11.0833 1.75 10.4304 1.75 9.625V4.95833C1.75 4.15292 2.40292 3.5 3.20833 3.5Z" strokeWidth="1.05" stroke="#475467" />
      <path d="M1.75 5.83333H12.25" strokeWidth="1.05" stroke="#475467" />
      <path d="M9.62503 9.21666C10.0438 9.21666 10.3834 8.87715 10.3834 8.45833C10.3834 8.03951 10.0438 7.7 9.62503 7.7C9.20622 7.7 8.8667 8.03951 8.8667 8.45833C8.8667 8.87715 9.20622 9.21666 9.62503 9.21666Z" fill="#475467" />
    </svg>
  );
}

export function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
      <path d="M2 4L6 8L10 4" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" stroke="#475467" />
    </svg>
  );
}

export function ArrowRightIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="M3.75 9H14.25" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="white" />
      <path d="M9 3.75L14.25 9L9 14.25" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="white" />
    </svg>
  );
}

export function SlidersIcon() {
  return (
    <svg width="16" height="13" viewBox="0 0 16 13" fill="none" aria-hidden>
      <path d="M15.25 1.25H0.75C0.335786 1.25 0 1.58579 0 2C0 2.41421 0.335786 2.75 0.75 2.75H15.25C15.6642 2.75 16 2.41421 16 2C16 1.58579 15.6642 1.25 15.25 1.25Z" fill="#475467" />
      <path d="M15.25 5.75H0.75C0.335786 5.75 0 6.08579 0 6.5C0 6.91421 0.335786 7.25 0.75 7.25H15.25C15.6642 7.25 16 6.91421 16 6.5C16 6.08579 15.6642 5.75 15.25 5.75Z" fill="#475467" />
      <path d="M15.25 10.25H0.75C0.335786 10.25 0 10.5858 0 11C0 11.4142 0.335786 11.75 0.75 11.75H15.25C15.6642 11.75 16 11.4142 16 11C16 10.5858 15.6642 10.25 15.25 10.25Z" fill="#475467" />
      <path d="M5 4C6.10457 4 7 3.10457 7 2C7 0.89543 6.10457 0 5 0C3.89543 0 3 0.89543 3 2C3 3.10457 3.89543 4 5 4Z" fill="white" strokeWidth="1.5" stroke="#475467" />
      <path d="M11 8.5C12.1046 8.5 13 7.60457 13 6.5C13 5.39543 12.1046 4.5 11 4.5C9.89543 4.5 9 5.39543 9 6.5C9 7.60457 9.89543 8.5 11 8.5Z" fill="white" strokeWidth="1.5" stroke="#475467" />
      <path d="M5 13C6.10457 13 7 12.1046 7 11C7 9.89543 6.10457 9 5 9C3.89543 9 3 9.89543 3 11C3 12.1046 3.89543 13 5 13Z" fill="white" strokeWidth="1.5" stroke="#475467" />
    </svg>
  );
}

export function CheckSmallIcon() {
  return (
    <svg width="10" height="8" viewBox="0 0 10 8" fill="none" aria-hidden>
      <path d="M1 4L3.8 6.6L9 1.4" stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="M16.35 7.6875H15.75V7.5H9V10.5H13.2375C12.6375 12.2625 10.95 13.5 9 13.5C6.525 13.5 4.5 11.475 4.5 9C4.5 6.525 6.525 4.5 9 4.5C10.1625 4.5 11.175 4.95 11.9625 5.6625L14.1 3.525C12.75 2.2875 10.9875 1.5 9 1.5C4.8375 1.5 1.5 4.8375 1.5 9C1.5 13.1625 4.8375 16.5 9 16.5C13.1625 16.5 16.5 13.1625 16.5 9C16.5 8.5125 16.4625 8.1 16.35 7.6875Z" fill="#FFC107" />
      <path d="M2.36249 5.5125L4.83749 7.3125C5.51249 5.6625 7.12499 4.5 8.99999 4.5C10.1625 4.5 11.175 4.95 11.9625 5.6625L14.1 3.525C12.75 2.2875 10.9875 1.5 8.99999 1.5C6.11249 1.5 3.63749 3.1125 2.36249 5.5125Z" fill="#FF3D00" />
      <path d="M9.00001 16.5C10.95 16.5 12.7125 15.75 14.025 14.55L11.7 12.6C10.95 13.1625 10.0125 13.5 9.00001 13.5C7.05001 13.5 5.40001 12.2625 4.76251 10.5L2.32501 12.375C3.56251 14.85 6.07501 16.5 9.00001 16.5Z" fill="#4CAF50" />
      <path d="M16.35 7.6875H15.75V7.5H9V10.5H13.2375C12.9375 11.325 12.4125 12.075 11.7 12.6L14.025 14.55C13.875 14.7 16.5 12.75 16.5 9C16.5 8.5125 16.4625 8.1 16.35 7.6875Z" fill="#1976D2" />
    </svg>
  );
}

export function PhoneIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <path d="M6.375 1.5H11.625C12.6605 1.5 13.5 2.33947 13.5 3.375V14.625C13.5 15.6605 12.6605 16.5 11.625 16.5H6.375C5.33947 16.5 4.5 15.6605 4.5 14.625V3.375C4.5 2.33947 5.33947 1.5 6.375 1.5Z" strokeWidth="1.35" stroke="#111827" />
      <path d="M8.25 13.5H9.75" strokeWidth="1.35" strokeLinecap="round" stroke="#111827" />
    </svg>
  );
}

/** Vòng tròn xanh có dấu tích (Signed out 40px, Payment received 48px). */
export function SuccessCircle({ size = 40 }: { size?: number }) {
  return (
    <svg className="result-icon" width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden>
      <circle cx="24" cy="24" r="24" fill="#ECFDF3" />
      <path d="M15.5 24.5L21 30L32.5 18.5" stroke="#067647" strokeWidth="2.64" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function WarningCircle({ size = 48 }: { size?: number }) {
  return (
    <svg className="result-icon" width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden>
      <circle cx="24" cy="24" r="24" fill="#FFFAEB" />
      <path d="M24 16V28" stroke="#B54708" strokeWidth="2.64" strokeLinecap="round" />
      <circle cx="24" cy="33" r="1.6" fill="#B54708" />
    </svg>
  );
}

export function ReviewOkIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <circle cx="9" cy="9" r="9" fill="#17B26A" />
      <path d="M5.6 9.2L7.9 11.4L12.4 6.8" stroke="white" strokeWidth="1.64" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ReviewWarnIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" aria-hidden>
      <circle cx="9" cy="9" r="9" fill="#F79009" />
      <path d="M9 5V10" stroke="white" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="9" cy="12.8" r="1" fill="white" />
    </svg>
  );
}

export function PlayIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden>
      <path d="M6 4.2V15.8C6 16.4 6.7 16.8 7.2 16.4L15.6 10.6C16.1 10.3 16.1 9.7 15.6 9.4L7.2 3.6C6.7 3.2 6 3.6 6 4.2Z" fill="white" />
    </svg>
  );
}

/** Hình vuông "dừng" (nút huỷ run). */
export function StopIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
      <rect x="1" y="1" width="10" height="10" rx="2" fill="currentColor" />
    </svg>
  );
}

export function ConnectorIcon() {
  return (
    <svg width="24" height="10" viewBox="0 0 24 10" fill="none" aria-hidden>
      <rect x="0" y="4" width="18" height="2" fill="currentColor" />
      <path d="M17 0L24 5L17 10V0Z" fill="currentColor" />
    </svg>
  );
}

export function StatusDone() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
      <path d="M11 22C17.0751 22 22 17.0751 22 11C22 4.92487 17.0751 0 11 0C4.92487 0 0 4.92487 0 11C0 17.0751 4.92487 22 11 22Z" fill="#17B26A" />
      <path d="M6.5 11.2L9.5 14.2L15.5 8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" stroke="white" />
    </svg>
  );
}

export function StatusFailed() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
      <path d="M11 22C17.0751 22 22 17.0751 22 11C22 4.92487 17.0751 0 11 0C4.92487 0 0 4.92487 0 11C0 17.0751 4.92487 22 11 22Z" fill="#F04438" />
      <path d="M11 6V12.5" strokeWidth="2.2" strokeLinecap="round" stroke="white" />
      <path d="M11 17.3C11.7179 17.3 12.3 16.7179 12.3 16C12.3 15.282 11.7179 14.7 11 14.7C10.282 14.7 9.69995 15.282 9.69995 16C9.69995 16.7179 10.282 17.3 11 17.3Z" fill="white" />
    </svg>
  );
}

export function StatusRunning() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
      <path d="M11 20.5C16.2467 20.5 20.5 16.2467 20.5 11C20.5 5.75329 16.2467 1.5 11 1.5C5.75329 1.5 1.5 5.75329 1.5 11C1.5 16.2467 5.75329 20.5 11 20.5Z" fill="white" strokeWidth="3" stroke="#D1E9FF" />
      <path d="M11 1.5C13.5196 1.5 15.9359 2.50089 17.7175 4.28249C19.4991 6.06408 20.5 8.48044 20.5 11" strokeWidth="3" strokeLinecap="round" stroke="#175CD3" />
    </svg>
  );
}

const STEP_PATHS: Record<StepKey, string> = {
  make_dir:
    "M17 15.5834V19.125M17 19.125V22.6667M17 19.125H13.4583M17 19.125H20.5417M4.25 9.91671C4.25 9.16526 4.54851 8.44459 5.07986 7.91324C5.61122 7.38188 6.33189 7.08337 7.08333 7.08337H12.75L15.5833 9.91671H26.9167C27.6681 9.91671 28.3888 10.2152 28.9201 10.7466C29.4515 11.2779 29.75 11.9986 29.75 12.75V24.0834C29.75 24.8348 29.4515 25.5555 28.9201 26.0868C28.3888 26.6182 27.6681 26.9167 26.9167 26.9167H7.08333C6.33189 26.9167 5.61122 26.6182 5.07986 26.0868C4.54851 25.5555 4.25 24.8348 4.25 24.0834V9.91671Z",
  fetch_info:
    "M28.3333 28.3334L21.9583 21.9584M15.5833 11.3334V15.5834L18.4166 17.7084M24.0833 15.5834C24.0833 20.2778 20.2777 24.0834 15.5833 24.0834C10.8888 24.0834 7.08325 20.2778 7.08325 15.5834C7.08325 10.889 10.8888 7.08337 15.5833 7.08337C20.2777 7.08337 24.0833 10.889 24.0833 15.5834Z",
  download_media: "M16.9999 5.66663V21.25M24.0833 14.1666L16.9999 21.25L9.91659 14.1666M7.08325 28.3333H26.9166",
  split_video:
    "M11.3333 12.0417L18.3333 17M18.3333 17L28.3333 24.0833M18.3333 17L11.3333 21.9583M18.3333 17L28.3333 9.91667M12.0416 9.91667C12.0416 11.8727 10.4559 13.4583 8.49992 13.4583C6.54391 13.4583 4.95825 11.8727 4.95825 9.91667C4.95825 7.96066 6.54391 6.375 8.49992 6.375C10.4559 6.375 12.0416 7.96066 12.0416 9.91667ZM12.0416 24.0833C12.0416 26.0393 10.4559 27.625 8.49992 27.625C6.54391 27.625 4.95825 26.0393 4.95825 24.0833C4.95825 22.1273 6.54391 20.5417 8.49992 20.5417C10.4559 20.5417 12.0416 22.1273 12.0416 24.0833Z",
  compress_clips: "M12.7501 5.66663V12.75H5.66675M21.2501 5.66663V12.75H28.3334M12.7501 28.3333V21.25H5.66675M21.2501 28.3333V21.25H28.3334",
  gemini_reorder: "M17 4.25C17.85 10.625 23.375 16.15 29.75 17C23.375 17.85 17.85 23.375 17 29.75C16.15 23.375 10.625 17.85 4.25 17C10.625 16.15 16.15 10.625 17 4.25Z",
  remove_captions:
    "M9.91667 21.25H15.5833M18.4167 21.25H24.0833M9.91667 16.2917H24.0833M7.08333 7.08337H26.9167C28.4815 7.08337 29.75 8.3519 29.75 9.91671V24.0834C29.75 25.6482 28.4815 26.9167 26.9167 26.9167H7.08333C5.51853 26.9167 4.25 25.6482 4.25 24.0834V9.91671C4.25 8.3519 5.51853 7.08337 7.08333 7.08337Z",
  render_videos:
    "M22.6667 14.1667L29.75 9.91667V24.0833L22.6667 19.8333M7.08333 8.5H19.8333C21.3981 8.5 22.6667 9.76853 22.6667 11.3333V22.6667C22.6667 24.2315 21.3981 25.5 19.8333 25.5H7.08333C5.51853 25.5 4.25 24.2315 4.25 22.6667V11.3333C4.25 9.76853 5.51853 8.5 7.08333 8.5Z",
  gemini_voiceover: "M5.6665 8.5H28.3332M5.6665 15.5833H21.2498M5.6665 22.6667H15.5832M24.0832 19.8333L28.3332 24.0833L24.0832 28.3333",
  gemini_tts:
    "M7.0835 15.5833C7.0835 18.2134 8.12828 20.7357 9.98802 22.5955C11.8478 24.4552 14.3701 25.5 17.0002 25.5M17.0002 25.5C19.6302 25.5 22.1526 24.4552 24.0123 22.5955C25.872 20.7357 26.9168 18.2134 26.9168 15.5833M17.0002 25.5V29.75M17.0002 4.25C19.3474 4.25 21.2502 6.15279 21.2502 8.5V15.5833C21.2502 17.9305 19.3474 19.8333 17.0002 19.8333C14.653 19.8333 12.7502 17.9305 12.7502 15.5833V8.5C12.7502 6.15279 14.653 4.25 17.0002 4.25Z",
  compose_videos: "M7.0835 17.7083L13.4585 24.0833L26.9168 10.625",
};

export function StepIcon({ step }: { step: StepKey }) {
  return (
    <svg width="34" height="34" viewBox="0 0 34 34" fill="none" aria-hidden>
      <path d={STEP_PATHS[step]} strokeWidth="2.40833" strokeLinecap="round" strokeLinejoin="round" stroke="currentColor" />
    </svg>
  );
}

/** Liên kết bị đứt (trang 404). */
export function LinkBrokenIcon({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <g stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
        <path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71" />
        <path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71" />
        <path d="M8 2v3" />
        <path d="M2 8h3" />
        <path d="M16 19v3" />
        <path d="M19 16h3" />
      </g>
    </svg>
  );
}

export function SmallArrowRightIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path d="M3.333 8h9.334M8.667 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
