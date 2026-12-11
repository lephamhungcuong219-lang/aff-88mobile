import { Suspense } from "react";
import { PhonePage } from "@/components/AuthPages";

export default function Page() {
  return (
    <Suspense>
      <PhonePage />
    </Suspense>
  );
}
