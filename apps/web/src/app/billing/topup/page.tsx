import { Suspense } from "react";
import { TopupPage } from "@/components/BillingPages";

export default function Page() {
  return (
    <Suspense>
      <TopupPage />
    </Suspense>
  );
}
