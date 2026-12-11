"use client";

import { useRouter } from "next/navigation";

/** Quay lại trang trước; mở thẳng (không có lịch sử) thì về trang chủ. */
export function GoBackButton({ label }: { label: string }) {
  const router = useRouter();
  return (
    <button type="button" className="btn" onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}>
      {label}
    </button>
  );
}
