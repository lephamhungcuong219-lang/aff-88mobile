import { Suspense } from "react";
import { GooglePage } from "@/components/AuthPages";

export default function Page() {
  return (
    <Suspense>
      <GooglePage />
    </Suspense>
  );
}
