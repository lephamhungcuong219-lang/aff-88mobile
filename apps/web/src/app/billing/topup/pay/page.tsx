import { Suspense } from "react";
import { PayPage } from "@/components/BillingPages";

export default function Page() {
  return (
    <Suspense>
      <PayPage />
    </Suspense>
  );
}
