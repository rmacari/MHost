import { Suspense } from "react";
import { MHostWebmail } from "@/components/MHostWebmail";

export default function MailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#F4F6F9] text-sm text-slate-500">
          Carregando MHost Mail...
        </div>
      }
    >
      <MHostWebmail />
    </Suspense>
  );
}
