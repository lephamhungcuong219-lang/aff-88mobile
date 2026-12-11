import { Suspense } from "react";
import { VerifyPage } from "@/components/AuthPages";

export default function Page() {
  return (
    <Suspense>
      <VerifyPage />
    </Suspense>
  );
}
