"use client";

import { AuthGuard } from "@/components/Sesion";
import { PantallaCaptura } from "@/components/PantallaCaptura";

export default function Page() {
  return (
    <AuthGuard>
      <PantallaCaptura mode="MANUAL_COMPLETA" />
    </AuthGuard>
  );
}
