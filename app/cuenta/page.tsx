"use client";

import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { ambitosDe, describirAmbito } from "@/lib/permisos/permisos";
import type { Modulo } from "@/lib/api/tipos";
import { DatosLocales } from "@/components/DatosLocales";
import Link from "next/link";

/**
 * Detalle de lo que `captura_inicio` devolvió: permisos por módulo y ámbito,
 * versiones territoriales y límites. Sirve a la coordinación para verificar
 * una cuenta sin entrar al panel de Supabase.
 */
export default function CuentaPage() {
  return (
    <AuthGuard>
      <Detalle />
    </AuthGuard>
  );
}

const MODULOS: { codigo: Modulo; nombre: string }[] = [
  { codigo: "PROMOCION", nombre: "Promoción del voto" },
  { codigo: "DEFENSA", nombre: "Defensa del voto" },
];

function Detalle() {
  const { inicio, auth, recargar } = useSesion();

  return (
    <main>
      <BarraSuperior titulo="Tu cuenta" descripcion={inicio.cuenta.nombre_visible} />

      {MODULOS.map((m) => {
        const captura = ambitosDe(inicio.permisos, m.codigo, "CAPTURAR");
        const consulta = ambitosDe(inicio.permisos, m.codigo, "CONSULTAR");
        if (captura.length === 0 && consulta.length === 0) return null;
        return (
          <section className="tarjeta" key={m.codigo}>
            <h2>{m.nombre}</h2>
            {captura.length > 0 ? (
              <>
                <p className="subtitulo">Puedes capturar en</p>
                <ul className="lista">
                  {captura.map((a) => (
                    <li key={`c-${a.tipo}-${a.ref}`}>{describirAmbito(a)}</li>
                  ))}
                </ul>
              </>
            ) : null}
            {consulta.length > 0 ? (
              <>
                <p className="subtitulo">Puedes consultar en</p>
                <ul className="lista">
                  {consulta.map((a) => (
                    <li key={`q-${a.tipo}-${a.ref}`}>{describirAmbito(a)}</li>
                  ))}
                </ul>
              </>
            ) : null}
          </section>
        );
      })}

      {inicio.permisos.length === 0 ? (
        <div className="aviso" role="alert">
          Esta cuenta no tiene permisos vigentes.
        </div>
      ) : null}

      <section className="tarjeta">
        <h2>Versiones y límites del servidor</h2>
        <dl className="lista-datos">
          <div>
            <dt>Territorio activo</dt>
            <dd>{inicio.territorio.activa?.codigo ?? "—"}</dd>
          </div>
          <div>
            <dt>Versiones que aceptan recepción</dt>
            <dd>{inicio.territorio.aceptadas.map((v) => `${v.codigo} (${v.estado})`).join(", ") || "—"}</dd>
          </div>
          <div>
            <dt>Contrato de Promoción</dt>
            <dd>{inicio.promocion.contrato_version ?? "—"}</dd>
          </div>
          <div>
            <dt>Plantilla activa</dt>
            <dd>{inicio.promocion.plantilla_activa ?? "—"}</dd>
          </div>
          <div>
            <dt>Versión del catálogo de promotores</dt>
            <dd>{inicio.vinculos_version}</dd>
          </div>
          <div>
            <dt>Foto: tamaño máximo</dt>
            <dd>{inicio.limites.foto_max_bytes ? `${(inicio.limites.foto_max_bytes / 1024 / 1024).toFixed(1)} MiB` : "—"}</dd>
          </div>
          <div>
            <dt>Acuses por consulta</dt>
            <dd>{inicio.limites.max_ids_estado ?? "—"}</dd>
          </div>
          <div>
            <dt>Usuario de acceso</dt>
            <dd>{auth.email ?? auth.userId}</dd>
          </div>
        </dl>
        <button type="button" className="boton secundario" onClick={() => void recargar()}>
          Actualizar permisos
        </button>
      </section>

      <DatosLocales userId={auth.userId} />

      <section className="tarjeta">
        <h2>Privacidad</h2>
        <p className="pista">Qué datos recaba esta aplicación, dónde los guarda y qué queda en este teléfono.</p>
        <Link className="boton secundario" href="/privacidad" prefetch={false}>
          Aviso de privacidad (borrador)
        </Link>
      </section>
    </main>
  );
}
