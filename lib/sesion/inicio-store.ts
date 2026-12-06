"use client";

import { inicio as rpcInicio } from "@/lib/api/public";
import { ErrorApi } from "@/lib/api/errores";
import { puertoSupabase, type PuertoRpc } from "@/lib/api/transporte";
import type { Inicio } from "@/lib/api/tipos";

/**
 * Una sola llamada a `captura_inicio` por sesión y por pestaña, compartida
 * entre pantallas.
 *
 * AISLAMIENTO DE SESIONES (corrección de la Entrega A): cada carga lleva un
 * número de generación y el `userId` con el que se pidió. Al cerrar sesión o
 * cambiar de usuario la generación avanza; una respuesta que llegue tarde con
 * una generación vieja se descarta sin tocar el estado visible. Así una
 * petición iniciada bajo la cuenta A nunca pinta el menú de la cuenta B.
 *
 * Deliberadamente SIN copia en IndexedDB: un permiso revocado no debe
 * sobrevivir en el teléfono. Si no hay señal, la pantalla lo dice y ofrece
 * reintentar.
 */

export type EstadoInicio =
  | { estado: "cargando" }
  | { estado: "listo"; datos: Inicio; userId: string }
  | { estado: "error"; error: ErrorApi; userId: string };

type Oyente = (estado: EstadoInicio) => void;

let actual: EstadoInicio = { estado: "cargando" };
let generacion = 0;
let usuarioActual: string | null = null;
let enVuelo: { generacion: number; promesa: Promise<void> } | undefined;
const oyentes = new Set<Oyente>();
let puertoActivo: PuertoRpc = puertoSupabase;

function emitir(nuevo: EstadoInicio) {
  actual = nuevo;
  for (const o of oyentes) o(actual);
}

export function estadoInicioActual(): EstadoInicio {
  return actual;
}

export function generacionActual(): number {
  return generacion;
}

export function suscribirInicio(oyente: Oyente): () => void {
  oyentes.add(oyente);
  oyente(actual);
  return () => {
    oyentes.delete(oyente);
  };
}

/**
 * Carga (o reutiliza) el inicio para `userId`. Si el usuario cambió respecto
 * al anterior, se invalida todo lo pendiente antes de pedir.
 */
export function cargarInicio(userId: string, force = false): Promise<void> {
  if (usuarioActual !== userId) {
    invalidar();
    usuarioActual = userId;
  }
  if (!force && actual.estado === "listo" && actual.userId === userId) return Promise.resolve();
  if (enVuelo && enVuelo.generacion === generacion && !force) return enVuelo.promesa;

  const mia = ++generacion;
  emitir({ estado: "cargando" });

  const promesa = rpcInicio(puertoActivo)
    .then((datos) => {
      if (mia !== generacion || usuarioActual !== userId) return; // respuesta tardía de otra sesión
      emitir({ estado: "listo", datos, userId });
    })
    .catch((error: unknown) => {
      if (mia !== generacion || usuarioActual !== userId) return;
      emitir({
        estado: "error",
        error: error instanceof ErrorApi ? error : new ErrorApi("public.captura_inicio", "DESCONOCIDO"),
        userId,
      });
    })
    .finally(() => {
      if (enVuelo?.generacion === mia) enVuelo = undefined;
    });

  enVuelo = { generacion: mia, promesa };
  return promesa;
}

/** Invalida respuestas pendientes y vacía el estado. No recuerda el usuario. */
function invalidar() {
  generacion += 1;
  enVuelo = undefined;
  emitir({ estado: "cargando" });
}

/** Al cerrar sesión: nada de lo que llegue después puede pintarse. */
export function limpiarInicio() {
  usuarioActual = null;
  invalidar();
}

/** Sólo para pruebas: cambia el transporte y reinicia el estado. */
export function usarPuertoInicio(puerto: PuertoRpc) {
  puertoActivo = puerto;
  limpiarInicio();
}
