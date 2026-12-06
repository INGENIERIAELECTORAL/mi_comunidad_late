"use client";

import Link from "next/link";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { tieneAmbitoPromocion } from "@/lib/permisos/ambito-promocion";
import { AvisoError } from "@/components/AvisoError";
import { ALMOLOYA } from "@/lib/territorio/almoloya";

export default function PromocionPage() {
  return (
    <AuthGuard>
      <Promocion />
    </AuthGuard>
  );
}

function Promocion() {
  const { inicio } = useSesion();

  if (!tieneAmbitoPromocion(inicio)) {
    return (
      <main>
        <BarraSuperior titulo="Promoción del voto" />
        <AvisoError titulo="Sin acceso" mensaje="Tu cuenta no tiene permisos en Promoción para Almoloya del Río." />
      </main>
    );
  }

  const puedeCapturar = tieneAmbitoPromocion(inicio, "CAPTURAR");
  return (
    <main>
      <BarraSuperior titulo="Promoción del voto" descripcion={ALMOLOYA.nombre} />
      <nav className="opciones" aria-label="Acciones">
        {puedeCapturar ? (
          <Link className="boton" href="/promocion/capturar" prefetch={false}>Capturar persona</Link>
        ) : null}
        <Link className={puedeCapturar ? "boton secundario" : "boton"} href="/promocion/seccion" prefetch={false}>Ver una sección</Link>
        <Link className="boton secundario" href="/promocion/avance" prefetch={false}>Avance general</Link>
        {puedeCapturar ? (
          <>
            <Link className="boton secundario" href="/vinculos" prefetch={false}>Promotores</Link>
            <Link className="boton secundario" href="/pendientes" prefetch={false}>Pendientes y acuses</Link>
          </>
        ) : null}
      </nav>
    </main>
  );
}
