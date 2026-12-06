"use client";

import Link from "next/link";
import type { DraftMode } from "@/lib/queue/types";

/**
 * Salidas entre modalidades, siempre a la vista: si la cámara no abre, si el
 * OCR no lee o si la persona no trae credencial, nadie se queda atrapado.
 * El borrador de cada modalidad es independiente y se conserva.
 */
const MODALIDADES: Array<{ mode: DraftMode; etiqueta: string; href: string; ayuda: string }> = [
  { mode: "OCR", etiqueta: "Escanear INE", href: "/captura/ocr", ayuda: "leer la credencial con la cámara" },
  { mode: "MANUAL_COMPLETA", etiqueta: "Captura completa", href: "/captura/manual-completa", ayuda: "escribir todos los datos a mano" },
  { mode: "MANUAL_BASICA", etiqueta: "Captura básica", href: "/captura/manual-basica", ayuda: "sólo nombre, Clave de Elector y celular" },
];

export function AtajosCaptura({ actual, alSalir }: { actual: DraftMode; alSalir?: () => void }) {
  const otras = MODALIDADES.filter((m) => m.mode !== actual);
  return (
    <div className="tarjeta atajos" data-testid="atajos-captura">
      <h2>¿Se complica? Cambia de forma de captura</h2>
      <p className="pista">Lo que ya escribiste aquí se queda guardado en este teléfono.</p>
      <div className="opciones">
        {otras.map((m) => (
          <Link key={m.mode} className="boton secundario" href={m.href} prefetch={false} onClick={() => alSalir?.()}>
            {m.etiqueta}
          </Link>
        ))}
      </div>
      <ul className="ayuda-atajos">
        {otras.map((m) => (
          <li key={m.mode}>
            <strong>{m.etiqueta}</strong>: {m.ayuda}.
          </li>
        ))}
      </ul>
    </div>
  );
}
