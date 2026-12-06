"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { newCaptureId } from "@/lib/domain/capture-id";
import { DurableStorageUnavailableError, latestEditableDraft, saveFormDraft, type DraftMode } from "@/lib/storage/idb";
import { espejoBorrar, espejoGuardar, espejoLeer, fusionarArranque } from "@/lib/storage/espejo";
import { queueCapture } from "@/lib/queue/browser";
import { errorsFromIssues, focusFirstError, type FieldErrors } from "@/lib/ui/form-errors";
import { ORDEN_CAMPOS_PERSONA, VALORES_PERSONA_INICIAL, validarPersona, type ValoresPersona } from "@/lib/captura/persona";
import { bytesJson, construirSolicitudDefensa, construirSolicitudPromocion, dispositivoDeclarado } from "@/lib/captura/adaptadores";
import { mismoContexto, problemasDeVigencia, type ContextoCaptura } from "@/lib/captura/contexto";
import type { Inicio } from "@/lib/api/tipos";
import type { RequestPayload } from "@/lib/queue/types";

const AUTOSAVE_MS = 800;
const STORAGE_MESSAGE =
  "Este teléfono no puede guardar la captura de forma segura. Libera espacio, sal del modo privado o usa otro navegador antes de guardar.";

export type FaseGuardado = "inactivo" | "guardando" | "guardado";

/**
 * Conflicto de contexto: el borrador recuperado iba a un destino y la pantalla
 * del módulo acaba de elegir otro. No se decide en silencio: la persona elige.
 */
export type ConflictoContexto = { borrador: ContextoCaptura; sesion: ContextoCaptura };

export type CaptureFormState = {
  capturaId: string;
  valores: ValoresPersona;
  errores: FieldErrors;
  enviando: boolean;
  guardadaAviso: boolean;
  faseGuardado: FaseGuardado;
  /** Contexto efectivo del borrador (el que viajará). `null` si falta. */
  contexto: ContextoCaptura | null;
  conflicto: ConflictoContexto | null;
  /** Problemas de vigencia del contexto efectivo frente a `captura_inicio`. */
  caducidad: string[];
  usarContextoBorrador: () => void;
  usarContextoSesion: () => void;
  actualizar: (patch: Partial<ValoresPersona>) => void;
  guardar: () => Promise<void>;
  guardarBorradorAhora: () => void;
  continuar: () => void;
};

function announceStorageFailure() {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("storage:unavailable"));
}

/**
 * Hook heredado del donador con las adaptaciones de B y las correcciones B-1
 * y B-4:
 *   · el CONTEXTO (sección/posición/vínculo/versión o zona/casilla) se guarda
 *     con el borrador desde el primer cambio y es el que manda al reanudar;
 *     si difiere del elegido en sesión, se exige resolverlo; si caducó, se
 *     bloquea el envío hasta volver a elegir;
 *   · espejo síncrono en sessionStorage en cada cambio: salir antes de los
 *     800 ms del autoguardado no pierde lo escrito.
 *
 * El `captura_id` nace con el borrador y nunca se regenera para reintentos.
 */
export function useCaptureForm(options: {
  mode: DraftMode;
  ownerAuthId: string;
  contextoSesion: ContextoCaptura | null;
  inicio: Inicio;
  orgVersionActiva?: number | null;
  /**
   * Entrega E: se llama DESPUÉS de que la captura quedó encolada en IndexedDB
   * y ANTES de limpiar la pantalla, con el captura_id y el módulo que viajan.
   * Es donde se liga la fotografía de evidencia (si la persona lo autorizó).
   */
  alEncolar?: (capturaId: string, modulo: ContextoCaptura["modulo"]) => Promise<void>;
}): CaptureFormState {
  const { mode, ownerAuthId, contextoSesion, inicio, alEncolar } = options;
  const orgVersionActiva = options.orgVersionActiva ?? null;

  const [capturaId, setCapturaId] = useState<string>("");
  const [valores, setValores] = useState<ValoresPersona>(VALORES_PERSONA_INICIAL);
  const [errores, setErrores] = useState<FieldErrors>({});
  const [enviando, setEnviando] = useState(false);
  const [guardadaAviso, setGuardadaAviso] = useState(false);
  const [faseGuardado, setFaseGuardado] = useState<FaseGuardado>("inactivo");
  const [contextoBorrador, setContextoBorrador] = useState<ContextoCaptura | null | undefined>(undefined);
  /** La persona ya eligió qué contexto manda para este borrador. */
  const [decidido, setDecidido] = useState(false);

  const autosave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const capturaIdRef = useRef("");
  const valoresRef = useRef<ValoresPersona>(VALORES_PERSONA_INICIAL);
  const contextoRef = useRef<ContextoCaptura | null>(null);
  const sinGuardar = useRef(false);
  const guardandoRef = useRef(false);

  // Conflicto DERIVADO (no almacenado): el contexto de sesión llega después
  // del arranque (sessionStorage se lee tras montar), así que se evalúa en
  // cada render hasta que la persona decide.
  const conflicto = useMemo<ConflictoContexto | null>(
    () => (!decidido && contextoBorrador && contextoSesion && !mismoContexto(contextoBorrador, contextoSesion) ? { borrador: contextoBorrador, sesion: contextoSesion } : null),
    [decidido, contextoBorrador, contextoSesion],
  );

  // Contexto efectivo: el del borrador si existe; si no, el de sesión.
  const contexto: ContextoCaptura | null = contextoBorrador === undefined ? null : (contextoBorrador ?? contextoSesion);
  const modulo = contexto?.modulo ?? contextoSesion?.modulo ?? "PROMOCION";
  const caducidad = useMemo(() => (contexto ? problemasDeVigencia(contexto, inicio, { orgVersionActiva }) : []), [contexto, inicio, orgVersionActiva]);

  useEffect(() => {
    capturaIdRef.current = capturaId;
    valoresRef.current = valores;
    contextoRef.current = contexto;
  });

  // ---- Arranque: borrador durable + espejo síncrono ----------------------
  useEffect(() => {
    let active = true;
    void (async () => {
      let durable;
      let almacenOk = true;
      try {
        durable = await latestEditableDraft(mode, ownerAuthId);
      } catch {
        almacenOk = false;
      }
      if (!active) return;
      const espejo = espejoLeer(ownerAuthId, mode);
      const arranque = fusionarArranque(
        durable ? { captura_id: durable.captura_id, formData: durable.formData, contexto: durable.contexto ?? null, updatedAt: durable.updatedAt } : undefined,
        espejo,
      );

      if (arranque.captura_id && arranque.formData && typeof arranque.formData === "object") {
        const recuperado = { ...VALORES_PERSONA_INICIAL, ...(arranque.formData as Partial<ValoresPersona>) };
        capturaIdRef.current = arranque.captura_id;
        valoresRef.current = recuperado;
        setCapturaId(arranque.captura_id);
        setValores(recuperado);
        setContextoBorrador(arranque.contexto);
        if (durable?.status === "REQUIERE_CORRECCION") {
          setErrores({ _form: "El servidor no aceptó esta captura. Revisa los datos y vuelve a guardar." });
        }
        if (arranque.reescribir && almacenOk) {
          // El espejo era más reciente: se persiste ya en IndexedDB.
          void saveFormDraft({ captura_id: arranque.captura_id, ownerAuthId, modulo: (arranque.contexto ?? contextoSesion)?.modulo ?? "PROMOCION", mode, formData: recuperado, contexto: arranque.contexto ?? contextoSesion }).catch(() => announceStorageFailure());
        }
      } else {
        setCapturaId(newCaptureId());
        setContextoBorrador(null);
      }
      if (!almacenOk) {
        setErrores({ _form: STORAGE_MESSAGE });
        announceStorageFailure();
      }
    })();
    return () => {
      active = false;
    };
    // contextoSesion sólo importa en el arranque; cambiarlo después se maneja con `conflicto`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, ownerAuthId]);

  const persistirAhora = useCallback(
    (formData: ValoresPersona) => {
      const id = capturaIdRef.current;
      if (!id) return;
      sinGuardar.current = false;
      void saveFormDraft({ captura_id: id, ownerAuthId, modulo, mode, formData, contexto: contextoRef.current }).catch(() => {
        setErrores((a) => ({ ...a, _form: STORAGE_MESSAGE }));
        announceStorageFailure();
      });
    },
    [mode, modulo, ownerAuthId],
  );

  const guardarBorradorAhora = useCallback(() => {
    if (autosave.current) {
      clearTimeout(autosave.current);
      autosave.current = undefined;
    }
    if (!sinGuardar.current) return;
    persistirAhora(valoresRef.current);
  }, [persistirAhora]);

  useEffect(() => {
    const alOcultar = () => guardarBorradorAhora();
    window.addEventListener("pagehide", alOcultar);
    return () => {
      window.removeEventListener("pagehide", alOcultar);
      guardarBorradorAhora();
    };
  }, [guardarBorradorAhora]);

  const actualizar = useCallback(
    (patch: Partial<ValoresPersona>) => {
      const siguiente = { ...valoresRef.current, ...patch };
      valoresRef.current = siguiente;
      sinGuardar.current = true;
      setValores(siguiente);

      // Espejo SÍNCRONO: sobrevive a salir antes del autoguardado.
      const id = capturaIdRef.current;
      if (id) espejoGuardar(ownerAuthId, mode, { captura_id: id, formData: siguiente, contexto: contextoRef.current, en: Date.now() });

      if (autosave.current) clearTimeout(autosave.current);
      autosave.current = setTimeout(() => persistirAhora(siguiente), AUTOSAVE_MS);

      setErrores((previo) => {
        const s = { ...previo };
        for (const k of Object.keys(patch)) delete s[k];
        delete s._form;
        return s;
      });
      setGuardadaAviso(false);
      setFaseGuardado("inactivo");
    },
    [mode, ownerAuthId, persistirAhora],
  );

  // Al fijar el contexto del borrador por primera vez, se persiste con él.
  const fijarContexto = useCallback(
    (c: ContextoCaptura) => {
      contextoRef.current = c;
      setContextoBorrador(c);
      setDecidido(true);
      setErrores((a) => {
        const s = { ...a };
        delete s._contexto;
        return s;
      });
      const id = capturaIdRef.current;
      if (id) {
        espejoGuardar(ownerAuthId, mode, { captura_id: id, formData: valoresRef.current, contexto: c, en: Date.now() });
        void saveFormDraft({ captura_id: id, ownerAuthId, modulo: c.modulo, mode, formData: valoresRef.current, contexto: c }).catch(() => announceStorageFailure());
      }
    },
    [mode, ownerAuthId],
  );

  const usarContextoBorrador = useCallback(() => {
    if (conflicto) fijarContexto(conflicto.borrador);
  }, [conflicto, fijarContexto]);

  const usarContextoSesion = useCallback(() => {
    if (conflicto) fijarContexto(conflicto.sesion);
    else if (contextoSesion) fijarContexto(contextoSesion);
  }, [conflicto, contextoSesion, fijarContexto]);

  const continuar = useCallback(() => {
    setGuardadaAviso(false);
    setFaseGuardado("inactivo");
  }, []);

  const guardar = useCallback(async () => {
    if (guardandoRef.current || enviando) return;
    guardandoRef.current = true;

    try {
      if (!capturaId || contextoBorrador === undefined) {
        setErrores({ _form: "Todavía estamos preparando la pantalla. Espera un momento y vuelve a tocar Guardar." });
        setTimeout(() => focusFirstError({ _form: "x" }, []), 0);
        return;
      }
      if (conflicto) {
        setErrores({ _contexto: "Este borrador iba a otra sección, posición o vínculo. Elige arriba cuál usar antes de guardar." });
        setTimeout(() => focusFirstError({ _contexto: "x" }, []), 0);
        return;
      }
      if (!contexto) {
        setErrores({ _contexto: "Falta elegir dónde va esta captura (sección, vínculo y posición, o zona/casilla). Vuelve al módulo y elígelo." });
        setTimeout(() => focusFirstError({ _contexto: "x" }, []), 0);
        return;
      }
      if (caducidad.length > 0) {
        setErrores({ _contexto: `El destino de este borrador ya no está vigente (${caducidad.join("; ")}). Vuelve al módulo y elige de nuevo.` });
        setTimeout(() => focusFirstError({ _contexto: "x" }, []), 0);
        return;
      }

      setEnviando(true);
      setFaseGuardado("guardando");

      const r = validarPersona(valores);
      if (!r.ok) {
        const nuevos = errorsFromIssues(r.issues);
        setErrores(nuevos);
        setFaseGuardado("inactivo");
        setTimeout(() => focusFirstError(nuevos, ORDEN_CAMPOS_PERSONA), 0);
        return;
      }

      let payload: RequestPayload;
      if (contexto.modulo === "PROMOCION") {
        const solicitud = construirSolicitudPromocion(contexto, r.persona, capturaId, new Date().toISOString(), dispositivoDeclarado(typeof navigator === "undefined" ? undefined : navigator.userAgent));
        const max = inicio.limites.max_bytes_solicitud;
        if (max && bytesJson(solicitud) > max) {
          setErrores({ _form: "La captura es demasiado larga para el servidor. Acorta el domicilio o el nombre." });
          setFaseGuardado("inactivo");
          return;
        }
        payload = { modulo: "PROMOCION", solicitud };
      } else {
        const solicitud = construirSolicitudDefensa(contexto, r.persona, capturaId);
        if (bytesJson(solicitud) > 32 * 1024) {
          setErrores({ _form: "La captura es demasiado larga para el servidor. Acorta el domicilio o el nombre." });
          setFaseGuardado("inactivo");
          return;
        }
        payload = { modulo: "DEFENSA", solicitud };
      }

      setErrores({});
      if (autosave.current) clearTimeout(autosave.current);
      sinGuardar.current = false;

      // Persistir durablemente en IndexedDB ANTES de tocar la red, con su contexto.
      await queueCapture(payload, valores, ownerAuthId, mode, contexto);
      espejoBorrar(ownerAuthId, mode);
      if (alEncolar) await alEncolar(capturaId, contexto.modulo).catch(() => undefined);
      window.dispatchEvent(new CustomEvent("capture:queued", { detail: { capturaId } }));

      // Nuevo borrador: hereda el contexto de la pantalla (la siguiente persona
      // suele ir al mismo sitio) y un id nuevo porque es una captura NUEVA.
      const siguienteId = newCaptureId();
      valoresRef.current = VALORES_PERSONA_INICIAL;
      capturaIdRef.current = siguienteId;
      setValores(VALORES_PERSONA_INICIAL);
      setCapturaId(siguienteId);
      setContextoBorrador(null);
      setDecidido(false);
      setFaseGuardado("guardado");
      setGuardadaAviso(true);
    } catch (error) {
      const storageFailure = error instanceof DurableStorageUnavailableError;
      setFaseGuardado("inactivo");
      setErrores({ _form: storageFailure ? STORAGE_MESSAGE : "No pudimos guardar la captura en este teléfono. Revisa el espacio y vuelve a intentar." });
      if (storageFailure) announceStorageFailure();
      setTimeout(() => focusFirstError({ _form: "x" }, []), 0);
    } finally {
      guardandoRef.current = false;
      setEnviando(false);
    }
  }, [alEncolar, caducidad, capturaId, conflicto, contexto, contextoBorrador, enviando, inicio.limites.max_bytes_solicitud, mode, ownerAuthId, valores]);

  return {
    capturaId,
    valores,
    errores,
    enviando,
    guardadaAviso,
    faseGuardado,
    contexto,
    conflicto,
    caducidad,
    usarContextoBorrador,
    usarContextoSesion,
    actualizar,
    guardar,
    guardarBorradorAhora,
    continuar,
  };
}
