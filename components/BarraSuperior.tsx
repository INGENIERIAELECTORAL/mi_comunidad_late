"use client";

import Link from "next/link";

/**
 * Cabecera de pantallas internas. `Atrás` es un enlace a un destino FIJO
 * (`/inicio` por defecto), no `history.back()`: en campo las pantallas se abren
 * desde sitios distintos y el historial no siempre lleva a donde la persona
 * espera. `alSalir` permite volcar un borrador antes de irse.
 */
export function BarraSuperior({
  titulo,
  descripcion,
  volverA = "/inicio",
  alSalir,
}: {
  titulo: string;
  descripcion?: string;
  volverA?: string;
  alSalir?: () => void;
}) {
  return (
    <header className="barra-superior">
      <div className="barra-superior-fila">
        <Link className="boton-atras" href={volverA} prefetch={false} onClick={() => alSalir?.()}>
          <span aria-hidden="true">←</span> Atrás
        </Link>
        <h1>{titulo}</h1>
      </div>
      {descripcion ? <p className="pista">{descripcion}</p> : null}
    </header>
  );
}
