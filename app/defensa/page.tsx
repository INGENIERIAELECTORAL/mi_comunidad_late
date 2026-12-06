"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { BarraSuperior } from "@/components/BarraSuperior";
import { AvisoError } from "@/components/AvisoError";
import { opcionesTerritorioDefensa } from "@/lib/permisos/ambito-defensa";
import { ALMOLOYA } from "@/lib/territorio/almoloya";
import { cargarVersionDefensa } from "@/lib/defensa/version-store";
import { puertoSupabase } from "@/lib/api/transporte";
import { ErrorApi } from "@/lib/api/errores";
import type { CatalogoVersionDefensa } from "@/lib/schemas/defensa";

/** Entrada a Defensa: versión organizativa, reglas de cupo y accesos. */
export default function DefensaPage() {
  return (
    <AuthGuard>
      <Defensa />
    </AuthGuard>
  );
}

function Defensa() {
  const { auth, inicio } = useSesion();
  const [catalogo, setCatalogo] = useState<CatalogoVersionDefensa | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [consulta, setConsulta] = useState(0);
  const territorio = opcionesTerritorioDefensa(inicio);
  const conAcceso = territorio.distritos.length > 0;

  useEffect(() => {
    if (!conAcceso) return;
    let activo = true;
    cargarVersionDefensa(puertoSupabase, auth.userId, 0)
      .then((c) => activo && setCatalogo(c))
      .catch((e: unknown) => activo && setError(e instanceof ErrorApi ? e.mensaje : "No se pudo consultar la versión de Defensa."))
      .finally(() => activo && setCargando(false));
    return () => {
      activo = false;
    };
  }, [auth.userId, conAcceso, consulta]);

  if (!conAcceso) {
    return (
      <main>
        <BarraSuperior titulo="Defensa del voto" />
        <AvisoError titulo="Sin acceso" mensaje="Tu cuenta no tiene permisos en Defensa. Si los necesitas, pide a tu coordinación que te los asigne." />
      </main>
    );
  }
  const puedeCapturar = !territorio.soloConsulta;

  return (
    <main>
      <BarraSuperior titulo="Defensa del voto" descripcion={ALMOLOYA.nombre} />

      <nav className="opciones" aria-label="Acciones">
        <Link className="boton" href="/defensa/zonas" prefetch={false}>
          Zonas RG y casillas
        </Link>
        <Link className="boton secundario" href="/vinculos" prefetch={false}>
          Promotores
        </Link>
        <Link className="boton secundario" href="/pendientes" prefetch={false}>
          Pendientes y acuses
        </Link>
      </nav>

      <section className="tarjeta">
        <h2>Distrito local {ALMOLOYA.distritoLocal}</h2>
        <p>{puedeCapturar ? "Puedes consultar las zonas y capturar." : "Tu cuenta tiene permiso de consulta."}</p>
      </section>

      <section className="tarjeta" data-testid="version-defensa">
        <h2>Versión organizativa y reglas</h2>
        {cargando ? (
          <p className="estado-proceso" role="status">
            <span className="indicador" aria-hidden="true" /> Consultando versión…
          </p>
        ) : error ? (
          <>
            <AvisoError titulo="No se pudo consultar" mensaje={error} />
            <button type="button" className="boton secundario" onClick={() => {
              setError(null);
              setCargando(true);
              setConsulta((anterior) => anterior + 1);
            }}>Volver a intentar</button>
          </>
        ) : catalogo ? (
          <>
            <dl className="lista-datos">
              <div>
                <dt>Versión</dt>
                <dd>{catalogo.codigo}</dd>
              </div>
              <div>
                <dt>Activada</dt>
                <dd>{new Date(catalogo.activada_en).toLocaleDateString("es-MX", { dateStyle: "medium", timeZone: ALMOLOYA.zonaHoraria })}</dd>
              </div>
              <div>
                <dt>Territorio compatible</dt>
                <dd>{catalogo.territorio_compatible ? "sí" : "no"}</dd>
              </div>
              <div>
                <dt>Reglas de cupo</dt>
                <dd>{catalogo.reglas?.codigo ?? "sin reglas aprobadas"}</dd>
              </div>
            </dl>
            {catalogo.reglas ? (
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Rol</th>
                    <th>Tipo</th>
                    <th>Calidad</th>
                    <th className="num">Espacios</th>
                    <th className="num">Candidaturas/espacio</th>
                  </tr>
                </thead>
                <tbody>
                  {catalogo.reglas.cupos.map((c, i) => (
                    <tr key={i}>
                      <td>{c.rol}</td>
                      <td>{c.tipo_casilla === "*" ? "todas" : c.tipo_casilla ?? "todas"}</td>
                      <td>{c.calidad.toLowerCase()}</td>
                      <td className="num">{c.espacios}</td>
                      <td className="num">{c.candidaturas_por_espacio}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            <p className="pista">
              Cada zona RG tiene un puesto titular y uno suplente. Cada puesto admite hasta dos candidaturas provisionales.
            </p>
          </>
        ) : null}
      </section>
    </main>
  );
}
