"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSesion } from "@/components/Sesion";
import { StatusStrip, useEstadoEnvio } from "@/components/StatusStrip";
import { AtajosCaptura } from "@/components/AtajosCaptura";
import { BarraSuperior } from "@/components/BarraSuperior";
import { SelectorFoto } from "@/components/SelectorFoto";
import { ConfirmacionCaptura } from "@/components/ConfirmacionCaptura";
import { ErrorSummary } from "@/components/FieldError";
import { FormularioPersona } from "@/components/FormularioPersona";
import { useCaptureForm } from "@/components/useCaptureForm";
import { getBrowserSupabase } from "@/lib/supabase/browser";
import { fetchWithTimeout, RequestTimeoutError } from "@/lib/net/http";
import { ocrResultSchema } from "@/lib/schemas/ocr";
import { describirContexto, leerContexto, type ContextoCaptura } from "@/lib/captura/contexto";
import { ETIQUETAS_PERSONA } from "@/lib/captura/persona";
import type { DraftMode } from "@/lib/queue/types";
import { cargarVersionDefensa, versionDefensaActual } from "@/lib/defensa/version-store";
import { puertoSupabase } from "@/lib/api/transporte";
import { adjuntarFotoEvidencia, syncFotos } from "@/lib/fotos/browser";
import { mensajeRechazoFoto } from "@/lib/fotos/validar";
import { ReconocimientoAviso, useAvisoReconocido } from "@/components/ReconocimientoAviso";

const OCR_TIMEOUT_MS = 30_000;

type EstadoOcr = "sin-foto" | "preparando" | "lista" | "leyendo" | "leida" | "fallo";

/** Códigos de `prepareOcrImage` → qué hacer, en el idioma de la persona. */
function mensajeDePreparacion(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? String((error as { code: unknown }).code) : "";
  switch (code) {
    case "IMAGE_TOO_LARGE_TO_DECODE":
      return "Esa foto es demasiado grande para este teléfono. Tómala con el botón de cámara de la aplicación o captura los datos a mano.";
    case "CONTAINER_UNDECODABLE":
      return "Este teléfono no puede abrir el formato de esa foto. Vuelve a tomarla con la cámara de la aplicación o captura los datos a mano.";
    case "UNSUPPORTED_IMAGE":
      return "Ese archivo no es una fotografía que podamos leer. Toma la foto con la cámara o captura los datos a mano.";
    case "IMAGE_TOO_LARGE_AFTER_COMPRESSION":
      return "No pudimos dejar la foto en un tamaño enviable. Toma otra con más luz y menos fondo, o captura los datos a mano.";
    default:
      return "No pudimos preparar la foto. Toma otra o usa la captura manual.";
  }
}

const TITULOS: Record<DraftMode, string> = {
  OCR: "Escanear INE",
  MANUAL_COMPLETA: "Captura completa",
  MANUAL_BASICA: "Captura básica",
};

/**
 * Pantalla de captura compartida por las tres modalidades. Hereda del donador
 * la máquina de estados del OCR (sin-foto → preparando → lista → leyendo →
 * leida/fallo), el doble cerrojo (`disabled` + `leyendo.current`), la
 * limpieza SÓLO de desmontaje (`[]`, nunca `[previewUrl]`) y las salidas
 * visibles en cada fallo. Lo nuevo: el contexto (sección/vínculo/posición o
 * zona/casilla) viene del módulo, y el guardado lo arma el adaptador real.
 */
export function PantallaCaptura({ mode }: { mode: DraftMode }) {
  const { auth, inicio } = useSesion();
  const ownerAuthId = auth.userId;
  const envio = useEstadoEnvio(ownerAuthId);

  const [contexto, setContexto] = useState<ContextoCaptura | null | undefined>(undefined);
  useEffect(() => {
    // sessionStorage sólo existe en el navegador: se lee tras montar, fuera del render.
    let activo = true;
    queueMicrotask(() => {
      if (activo) setContexto(leerContexto(ownerAuthId));
    });
    return () => {
      activo = false;
    };
  }, [ownerAuthId]);

  // Defensa: se comprueba la versión organizativa activa antes de permitir el envío.
  const [orgVersionActiva, setOrgVersionActiva] = useState<number | null>(versionDefensaActual(ownerAuthId)?.org_version_id ?? null);
  const esDefensa = (contexto ?? null)?.modulo === "DEFENSA";
  useEffect(() => {
    if (!esDefensa) return;
    let activo = true;
    cargarVersionDefensa(puertoSupabase, ownerAuthId)
      .then((c) => {
        if (activo) setOrgVersionActiva(c.org_version_id);
      })
      .catch(() => undefined); // sin señal: el servidor es la autoridad al recibir
    return () => {
      activo = false;
    };
  }, [esDefensa, ownerAuthId]);

  // ---------------- Evidencia fotográfica (opcional, con consentimiento) ----------------
  // La imagen preparada para el OCR es TEMPORAL (memoria). Sólo si la persona
  // capturista marca aquí que la persona fue informada y autoriza conservarla,
  // esa misma imagen JPEG se liga a la captura como fotografía privada de
  // evidencia y se sube cuando el servidor acuse la captura.
  const [guardarEvidencia, setGuardarEvidencia] = useState(false);
  const [avisoEvidencia, setAvisoEvidencia] = useState<string | null>(null);
  const [resultadoEvidencia, setResultadoEvidencia] = useState<"ligada" | "rechazada" | "sin-foto" | null>(null);
  const optimizada = useRef<File | null>(null);
  const guardarEvidenciaRef = useRef(false);
  useEffect(() => {
    guardarEvidenciaRef.current = guardarEvidencia;
  }, [guardarEvidencia]);

  const alEncolar = useCallback(
    async (capturaId: string, modulo: ContextoCaptura["modulo"]) => {
      if (!guardarEvidenciaRef.current) {
        setResultadoEvidencia(null);
        return;
      }
      const archivo = optimizada.current;
      if (!archivo) {
        setResultadoEvidencia("sin-foto");
        setAvisoEvidencia("No había fotografía lista: la captura se guardó sin evidencia.");
        return;
      }
      const r = await adjuntarFotoEvidencia({ capturaId, ownerAuthId, modulo, tipo: "INE_FRENTE", archivo, limites: inicio.limites });
      if (r.ok) {
        setResultadoEvidencia("ligada");
        setAvisoEvidencia(null);
        void syncFotos();
      } else {
        setResultadoEvidencia("rechazada");
        setAvisoEvidencia(r.motivo === "SIN_WEBCRYPTO" ? "Este navegador no puede calcular la huella de la foto; la captura se guardó sin evidencia." : r.motivo === "ALMACEN" ? "Este teléfono no pudo guardar la foto; la captura se guardó sin evidencia." : mensajeRechazoFoto(r.motivo));
      }
    },
    [inicio.limites, ownerAuthId],
  );

  const avisoReconocido = useAvisoReconocido(ownerAuthId);
  const form = useCaptureForm({ mode, ownerAuthId, contextoSesion: contexto ?? null, inicio, orgVersionActiva, alEncolar });
  const contextoEfectivo = form.contexto;

  // ---------------- OCR (sólo modalidad OCR) ----------------
  const [estado, setEstado] = useState<EstadoOcr>("sin-foto");
  const [mensajeOcr, setMensajeOcr] = useState<string | null>(null);
  const [ofrecerSalidas, setOfrecerSalidas] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [resumenImagen, setResumenImagen] = useState<string | null>(null);
  const [hayFoto, setHayFoto] = useState(false);

  /** La fotografía preparada vive en memoria; sólo pasa a IndexedDB si la persona autoriza la evidencia al guardar. */
  const abort = useRef<AbortController | null>(null);
  const previewRef = useRef<string | null>(null);
  /** Cerrojo síncrono contra doble lectura. */
  const leyendo = useRef(false);

  // Limpieza SÓLO de desmontaje. Ver manual §3: añadir `previewUrl` aquí
  // destruía `optimizada.current` tras cada miniatura y el botón quedaba mudo.
  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
      abort.current?.abort();
      optimizada.current = null;
    };
  }, []);

  const recibirFoto = useCallback(async (blob: Blob) => {
    setEstado("preparando");
    setMensajeOcr(null);
    setOfrecerSalidas(false);
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    try {
      const { prepareOcrImage } = await import("@/lib/image/browser");
      const { file, report } = await prepareOcrImage(blob, undefined, controller.signal);
      optimizada.current = file;
      setHayFoto(true);
      const url = URL.createObjectURL(file);
      setPreviewUrl((anterior) => {
        if (anterior) URL.revokeObjectURL(anterior);
        return url;
      });
      previewRef.current = url;
      setResumenImagen(`${report.finalWidth}×${report.finalHeight} px · ${(report.finalBytes / 1_000_000).toFixed(2)} MB`);
      setEstado("lista");
    } catch (error) {
      if (error instanceof Error && error.name === "ImageCancelledError") return;
      optimizada.current = null;
      setHayFoto(false);
      setEstado("fallo");
      setOfrecerSalidas(true);
      setMensajeOcr(mensajeDePreparacion(error));
    }
  }, []);

  const avisoSeleccion = useCallback((mensaje: string) => {
    setMensajeOcr(mensaje);
    setOfrecerSalidas(true);
  }, []);

  const leerConOcr = useCallback(async () => {
    if (leyendo.current) return;
    const file = optimizada.current;
    if (!file) {
      // Nunca un retorno mudo.
      setEstado("fallo");
      setOfrecerSalidas(true);
      setMensajeOcr("No hay ninguna foto lista. Toma una foto o elige una de la galería antes de leer.");
      return;
    }
    leyendo.current = true;
    setEstado("leyendo");
    setMensajeOcr(null);
    setOfrecerSalidas(false);
    try {
      const { data } = await getBrowserSupabase().auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("NO_SESSION");

      const body = new FormData();
      body.append("image", file, file.name); // reintentar NO recomprime

      const response = await fetchWithTimeout(
        "/api/ocr/ine",
        { method: "POST", headers: { Authorization: `Bearer ${token}` }, body, cache: "no-store" },
        { timeoutMs: OCR_TIMEOUT_MS },
      );

      if (!response.ok) {
        setEstado("fallo");
        setOfrecerSalidas(true);
        setMensajeOcr(
          response.status === 429
            ? "Hay mucho tráfico de lectura. Espera unos segundos y vuelve a intentar."
            : response.status === 401 || response.status === 403
              ? "Tu sesión no permite leer credenciales ahora. Vuelve a entrar o escribe los datos a mano."
              : "No se pudo leer la credencial. Puedes intentar otra vez o escribir los datos a mano.",
        );
        return;
      }

      let crudo: unknown;
      try {
        crudo = await response.json();
      } catch {
        setEstado("fallo");
        setOfrecerSalidas(true);
        setMensajeOcr("La lectura llegó cortada. Intenta de nuevo o escribe los datos a mano.");
        return;
      }
      const parsed = ocrResultSchema.safeParse(crudo);
      if (!parsed.success) {
        setEstado("fallo");
        setOfrecerSalidas(true);
        setMensajeOcr("La lectura llegó incompleta. Escribe los datos a mano.");
        return;
      }
      const r = parsed.data;
      form.actualizar({
        nombre_completo: r.nombre_completo ?? "",
        clave_elector: r.clave_elector ?? "",
        seccion_ine: r.seccion ?? "",
        domicilio: r.domicilio_ine_texto ?? "",
        domicilio_estado: r.domicilio_ine_texto ? "PRESENTE" : "",
        ocr_calidad: r.ocr_calidad ?? "",
        ocr_original: {
          nombre_completo: r.nombre_completo ?? "",
          clave_elector: r.clave_elector ?? "",
          seccion: r.seccion ?? "",
          domicilio_ine_texto: r.domicilio_ine_texto ?? "",
        },
      });
      setEstado("leida");
      if (r.ocr_calidad === "ILEGIBLE") setMensajeOcr("La credencial se leyó mal. Revisa campo por campo antes de guardar.");
      else if (!r.clave_elector) setMensajeOcr("No se pudo leer la Clave de Elector. Cópiala de la credencial antes de guardar.");
    } catch (error) {
      setEstado("fallo");
      setOfrecerSalidas(true);
      setMensajeOcr(
        error instanceof RequestTimeoutError
          ? "La lectura tardó demasiado. Intenta de nuevo o escribe los datos a mano."
          : "No hay conexión para leer la credencial. Puedes escribir los datos a mano.",
      );
    } finally {
      leyendo.current = false;
    }
  }, [form]);

  const reiniciarFoto = useCallback(() => {
    abort.current?.abort();
    optimizada.current = null;
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = null;
    setPreviewUrl(null);
    setResumenImagen(null);
    setHayFoto(false);
    setMensajeOcr(null);
    setOfrecerSalidas(false);
    setEstado("sin-foto");
    setGuardarEvidencia(false);
  }, []);

  const faseTexto = estado === "preparando" ? "Preparando imagen…" : estado === "leyendo" ? "Leyendo credencial…" : estado === "leida" ? "Revisa los datos" : null;
  const ocupado = estado === "preparando" || estado === "leyendo";
  const volverA = (contextoEfectivo ?? contexto)?.modulo === "DEFENSA" ? "/defensa" : "/promocion";

  // ---------------- Render ----------------
  if (contexto === undefined) {
    return (
      <main>
        <div className="estado-proceso" role="status" aria-live="polite">
          <span className="indicador" aria-hidden="true" /> Preparando la pantalla…
        </div>
      </main>
    );
  }

  if (form.guardadaAviso) {
    return (
      <>
        <StatusStrip userId={ownerAuthId} />
        <main>
          <BarraSuperior titulo={TITULOS[mode]} volverA={volverA} />
          <ConfirmacionCaptura
            onNueva={() => {
              reiniciarFoto();
              setResultadoEvidencia(null);
              setAvisoEvidencia(null);
              form.continuar();
            }}
            pendientes={envio.pendientes + envio.enviando + envio.inciertas}
            enLinea={envio.enLinea}
            volverA={volverA}
            evidencia={resultadoEvidencia}
            avisoEvidencia={avisoEvidencia}
          />
        </main>
      </>
    );
  }

  return (
    <>
      <StatusStrip userId={ownerAuthId} />
      <main>
        <BarraSuperior titulo={TITULOS[mode]} volverA={volverA} descripcion={contextoEfectivo ? describirContexto(contextoEfectivo) : undefined} alSalir={form.guardarBorradorAhora} />

        {!avisoReconocido.reconocido ? <ReconocimientoAviso userId={ownerAuthId} onReconocido={avisoReconocido.marcar} /> : null}

        {form.conflicto ? (
          <div className="aviso grave" role="alert" data-testid="conflicto-contexto">
            <strong>Este borrador iba a otro destino.</strong>
            <p style={{ margin: "6px 0 0" }}>
              Guardado para: <em>{describirContexto(form.conflicto.borrador)}</em>.<br />
              Acabas de elegir: <em>{describirContexto(form.conflicto.sesion)}</em>.
            </p>
            <div className="opciones">
              <button type="button" className="boton" onClick={form.usarContextoBorrador}>
                Seguir con el destino guardado
              </button>
              <button type="button" className="boton secundario" onClick={form.usarContextoSesion}>
                Cambiar al destino que acabo de elegir
              </button>
            </div>
          </div>
        ) : null}

        {!form.conflicto && contextoEfectivo && form.caducidad.length > 0 ? (
          <div className="aviso grave" role="alert" data-testid="contexto-caduco">
            <strong>El destino de este borrador ya no está vigente:</strong> {form.caducidad.join("; ")}.
            <p style={{ margin: "6px 0 0" }}>Lo escrito se conserva. Vuelve al módulo y elige de nuevo dónde va.</p>
            <div className="opciones">
              <Link className="boton" href={contextoEfectivo.modulo === "DEFENSA" ? "/defensa/zonas" : "/promocion/capturar"} prefetch={false} onClick={form.guardarBorradorAhora}>
                Elegir de nuevo
              </Link>
            </div>
          </div>
        ) : null}

        {!contextoEfectivo && !form.conflicto ? (
          <div className="aviso grave" role="alert">
            <strong>Falta elegir dónde va esta captura.</strong>
            <p style={{ margin: "6px 0 0" }}>Entra al módulo y elige sección, vínculo y posición (Promoción) o zona/casilla (Defensa). Puedes escribir aquí mientras tanto: se guarda como borrador.</p>
            <div className="opciones">
              <Link className="boton" href="/promocion/capturar" prefetch={false}>
                Elegir en Promoción
              </Link>
              <Link className="boton secundario" href="/defensa/zonas" prefetch={false}>
                Elegir en Defensa
              </Link>
            </div>
          </div>
        ) : null}

        {mode === "OCR" ? (
          <div className="tarjeta">
            <h2>1. Fotografía</h2>
            <p className="pista">La foto se usa para leer los datos y vive sólo en la memoria de esta pantalla. Leerla NO la guarda: sólo se conserva como evidencia si lo autorizas abajo, con la persona informada.</p>
            <SelectorFoto onFoto={(file) => void recibirFoto(file)} onAviso={avisoSeleccion} deshabilitada={ocupado} hayFoto={hayFoto} />

            {faseTexto ? (
              <p className="estado-proceso" role="status" aria-live="polite" data-testid="estado-ocr">
                {ocupado ? <span className="indicador" aria-hidden="true" /> : null}
                {faseTexto}
              </p>
            ) : null}

            {previewUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- object URL local; next/image no aplica */}
                <img src={previewUrl} alt="Fotografía tomada de la credencial" className="previsualizacion" />
                {resumenImagen ? <p className="pista">{resumenImagen}</p> : null}
              </>
            ) : null}

            {mensajeOcr ? (
              <div className={`aviso ${estado === "fallo" ? "grave" : ""}`} role="alert">
                {mensajeOcr}
              </div>
            ) : null}

            <button type="button" className="boton" disabled={ocupado} data-testid="boton-leer" onClick={() => void leerConOcr()}>
              {estado === "leyendo" ? (
                <>
                  <span className="indicador" aria-hidden="true" /> Leyendo credencial…
                </>
              ) : estado === "preparando" ? (
                <>
                  <span className="indicador" aria-hidden="true" /> Preparando imagen…
                </>
              ) : estado === "leida" ? (
                "Leer otra vez"
              ) : (
                "Leer credencial"
              )}
            </button>

            {ofrecerSalidas ? (
              <div className="salidas" data-testid="salidas-ocr">
                {hayFoto ? (
                  <button type="button" className="boton secundario" disabled={ocupado} onClick={() => void leerConOcr()}>
                    Intentar de nuevo
                  </button>
                ) : null}
                <Link className="boton secundario" href="/captura/manual-completa" prefetch={false} onClick={form.guardarBorradorAhora}>
                  Captura completa
                </Link>
                <Link className="boton secundario" href="/captura/manual-basica" prefetch={false} onClick={form.guardarBorradorAhora}>
                  Captura básica
                </Link>
              </div>
            ) : null}
          </div>
        ) : null}

        {mode === "OCR" && hayFoto ? (
          <div className="tarjeta" data-testid="evidencia-foto">
            <h2>Fotografía de evidencia (opcional)</h2>
            <p className="pista">
              Si lo marcas, esta misma fotografía JPEG (ya comprimida, {resumenImagen ?? "tamaño por calcular"}) se guardará en este teléfono junto con la captura y, cuando el servidor acuse la captura, se subirá al almacenamiento privado del proyecto por la ruta que el servidor autorice. Si no lo marcas, la foto se descarta al salir de esta pantalla.
            </p>
            <label className="casilla">
              <input type="checkbox" checked={guardarEvidencia} onChange={(e) => setGuardarEvidencia(e.target.checked)} data-testid="consentimiento-foto" />
              <span>La persona fue informada de que su credencial se fotografía y se conserva como evidencia, y está de acuerdo. Guardar esta foto con la captura.</span>
            </label>
            <p className="pista" data-testid="alcance-consentimiento">
              Esta marca de consentimiento se registra en este teléfono junto con la foto. Las RPC actuales del servidor no reciben un registro de consentimiento independiente: en el servidor queda la fotografía y su captura, no una constancia separada de que la persona fue informada. Texto de informe a la persona (borrador sujeto a revisión jurídica): <Link href="/privacidad" prefetch={false}>ver aviso de privacidad</Link>.
            </p>
          </div>
        ) : null}

        <ErrorSummary errors={form.errores} labels={ETIQUETAS_PERSONA} />

        <div className="tarjeta">
          <h2>{mode === "OCR" ? "2. Datos de la credencial" : "Datos de la persona"}</h2>
          <FormularioPersona valores={form.valores} errores={form.errores} onChange={form.actualizar} basica={mode === "MANUAL_BASICA"} leidaPorOcr={estado === "leida"} />

          {!avisoReconocido.reconocido ? <p className="pista">Para guardar, confirma arriba que leíste el aviso de privacidad.</p> : null}
          <button type="button" className="boton" disabled={form.enviando || !avisoReconocido.reconocido} aria-busy={form.enviando} onClick={() => void form.guardar()} data-testid="boton-guardar">
            {form.faseGuardado === "guardando" ? (
              <>
                <span className="indicador" aria-hidden="true" /> Guardando en este teléfono…
              </>
            ) : (
              "Guardar captura"
            )}
          </button>
        </div>

        <AtajosCaptura actual={mode} alSalir={form.guardarBorradorAhora} />
      </main>
    </>
  );
}
