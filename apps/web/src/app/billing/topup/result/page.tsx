import { Suspense } from "react";
import { TopupResultPage } from "@/components/BillingPages";

export default function Page() {
  return (
    <Suspense>
      <TopupResultPage />
    </Suspense>
  );
}
