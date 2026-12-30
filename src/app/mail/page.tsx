import { Suspense } from "react";
import { MHostLoadingSplash } from "@/components/MHostLoadingSplash";
import { MHostWebmail } from "@/components/MHostWebmail";

export default function MailPage() {
  return (
    <Suspense fallback={<MHostLoadingSplash variant="mail" />}>
      <MHostWebmail />
    </Suspense>
  );
}
