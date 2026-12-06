"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

/**
 * Confirmación de pantalla completa tras guardar EN EL TELÉFONO. Dice
 * exactamente dónde está el trabajo: guardado aquí, y si ya salió o no. La
 * recepción del servidor se confirma aparte, con acuse, en Pendientes.
 * Evita la recaptura humana por duda: dos salidas grandes y nada más.
 */
export function ConfirmacionCaptura({
  onNueva,
  pendientes,
  enLinea,
  volverA,
  evidencia = null,
  avisoEvidencia = null,
}: {
  onNueva: () => void;
  pendientes: number;
  enLinea: boolean;
  volverA: string;
  /** Entrega E: qué pasó con la fotografía de evidencia al guardar (null = no se pidió). */
  evidencia?: "ligada" | "rechazada" | "sin-foto" | null;
  avisoEvidencia?: string | null;
}) {
  const foco = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    foco.current?.focus();
  }, []);

  return (
    <div className="confirmacion" role="status" aria-live="polite" data-testid="confirmacion-captura">
      <div className="confirmacion-marca" aria-hidden="true" />
      <h2>Guardada en este teléfono</h2>
      <p className="confirmacion-detalle">
        {enLinea
          ? "Se está enviando al servidor. Cuando llegue el acuse aparecerá como «recibida» en Pendientes."
          : "No hay señal: se enviará sola cuando vuelva la conexión. Si cierras la aplicación, vuelve a abrirla para que termine el envío."}
      </p>
      {pendientes > 0 ? <p className="pista">{pendientes === 1 ? "Tienes 1 captura por enviar." : `Tienes ${pendientes} capturas por enviar.`}</p> : null}
      {evidencia === "ligada" ? (
        <p className="pista" data-testid="evidencia-ligada">
          Foto de evidencia guardada en este teléfono con la captura. Se subirá al almacenamiento privado cuando el servidor acuse la captura; su estado se ve en Pendientes.
        </p>
      ) : null}
      {evidencia === "rechazada" || evidencia === "sin-foto" ? (
        <div className="aviso" role="status" data-testid="evidencia-rechazada">
          {avisoEvidencia ?? "La captura se guardó sin fotografía de evidencia."}
        </div>
      ) : null}
      <div className="opciones">
        <button type="button" className="boton" ref={foco} onClick={onNueva}>
          Nueva captura
        </button>
        <Link className="boton secundario" href="/pendientes" prefetch={false}>
          Ver pendientes y acuses
        </Link>
        <Link className="boton secundario" href={volverA} prefetch={false}>
          Volver
        </Link>
      </div>
    </div>
  );
}
