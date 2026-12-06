"use client";

import { useCallback, useRef } from "react";

/**
 * Origen de la fotografía: dos acciones, un solo camino.
 *
 * ------------------------------------------------------------------
 * POR QUÉ NO HAY CÁMARA EMBEBIDA
 * ------------------------------------------------------------------
 * La versión anterior abría la cámara dentro de la aplicación con
 * `getUserMedia`, con vista previa en vídeo y un botón de cancelar. Eso añadía
 * un permiso que pedir, un estado que mantener, un stream que apagar y una
 * rama de fallo por cada teléfono que dijera que no — todo ello ANTES de que
 * existiera una imagen que leer.
 *
 * Se retiró. Las dos acciones usan la misma pieza del navegador que lleva
 * veinte años funcionando en todos los teléfonos: `<input type="file">`.
 *
 *   · `Tomar foto`        → `capture="environment"` abre la cámara TRASERA del
 *                           sistema. La app de cámara del teléfono ya sabe
 *                           enfocar, medir la luz y usar el flash mejor que
 *                           nosotros.
 *   · `Elegir de galería` → el mismo input sin `capture`.
 *
 * Las dos entregan un `File` al MISMO manejador, que alimenta el MISMO
 * pipeline: validación por bytes mágicos → orientación EXIF → resize →
 * compresión → Blob → previsualización → `Leer credencial` → `/api/ocr/ine`.
 *
 * No hay tercera opción de cámara, y no debe añadirse.
 *
 * Nunca se produce Base64 ni Data URL: lo que sale de aquí es un fichero
 * binario. La fotografía no se guarda en ningún sitio.
 */
export function SelectorFoto({
  onFoto,
  onAviso,
  deshabilitada,
  hayFoto,
}: {
  onFoto: (file: File) => void;
  /** Toda rama informa. Ninguna acción del capturista queda muda. */
  onAviso: (mensaje: string) => void;
  deshabilitada?: boolean;
  /** Cambia el texto de los botones cuando ya hay una foto en pantalla. */
  hayFoto?: boolean;
}) {
  const camara = useRef<HTMLInputElement | null>(null);
  const galeria = useRef<HTMLInputElement | null>(null);

  /**
   * Único punto de entrada de la imagen, compartido por las dos acciones.
   * Que sea uno solo es lo que garantiza que los dos caminos sean idénticos a
   * partir de aquí.
   */
  const recibirArchivo = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      // Se limpia SIEMPRE, para poder volver a elegir el mismo fichero.
      event.target.value = "";

      if (!file) {
        // Cancelar el selector es una acción del capturista y también responde.
        onAviso("No se eligió ninguna foto. Toca «Tomar foto» o «Elegir de galería».");
        return;
      }
      onFoto(file);
    },
    [onAviso, onFoto],
  );

  return (
    <div className="selector-foto">
      <button type="button" className="boton" disabled={deshabilitada} onClick={() => camara.current?.click()}>
        {hayFoto ? "Tomar otra foto" : "Tomar foto"}
      </button>

      <button
        type="button"
        className="boton secundario"
        disabled={deshabilitada}
        onClick={() => galeria.current?.click()}
      >
        Elegir de galería
      </button>

      {/*
        Entradas nativas. Ocultas a la vista porque cada una tiene su botón con
        texto propio, pero siguen siendo elementos de formulario reales: el
        navegador se encarga de permisos, orientación y de devolver un `File`.
      */}
      <input
        ref={camara}
        id="foto-camara"
        data-testid="entrada-camara"
        className="entrada-oculta"
        type="file"
        accept="image/*"
        capture="environment"
        tabIndex={-1}
        aria-hidden="true"
        onChange={recibirArchivo}
      />
      <input
        ref={galeria}
        id="foto-galeria"
        data-testid="entrada-galeria"
        className="entrada-oculta"
        type="file"
        accept="image/*"
        tabIndex={-1}
        aria-hidden="true"
        onChange={recibirArchivo}
      />
    </div>
  );
}
