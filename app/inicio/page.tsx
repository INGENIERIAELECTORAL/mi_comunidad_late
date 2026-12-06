"use client";

import Link from "next/link";
import { AuthGuard, useSesion } from "@/components/Sesion";
import { LogoutButton } from "@/components/LogoutButton";
import { opcionesMenu } from "@/lib/permisos/permisos";

/**
 * Menú principal. Las opciones salen de `captura_inicio.permisos`; nada está
 * escrito a mano. Una cuenta sin permisos ve la explicación, no botones muertos.
 */
export default function InicioPage() {
  return (
    <AuthGuard>
      <Menu />
    </AuthGuard>
  );
}

function Menu() {
  const { inicio, auth } = useSesion();
  const opciones = opcionesMenu(inicio);
  const esMock = inicio.cuenta.nombre_visible.includes("MOCK");

  return (
    <>
      <div className="tira" role="status" aria-live="polite">
        <span className="marca ok">Sesión activa</span>
        <span className="tira-cuenta">{inicio.cuenta.nombre_visible}</span>
        {esMock ? <span className="marca corte">MOCK — no es Supabase</span> : null}
      </div>

      <main>
        <header className="cabecera-marca compacta">
          <span className="logo-marca" aria-hidden="true" />
          <h1>Mi comunidad late</h1>
          <p className="pista">Almoloya del Río</p>
        </header>

        {opciones.length === 0 ? (
          <div className="aviso" role="alert">
            <strong>Tu cuenta está activa pero no tiene permisos vigentes.</strong>
            <p style={{ margin: "6px 0 0" }}>
              Pide a tu coordinación que te asigne Promoción o Defensa y vuelve a entrar.
            </p>
          </div>
        ) : (
          <nav className="opciones" aria-label="Módulos">
            {opciones.map((o) => (
              <Link key={o.id} className={`opcion-modulo${o.puedeCapturar ? "" : " solo-consulta"}`} href={o.href} prefetch={false}>
                <span className="opcion-titulo">{o.titulo}</span>
                <span className="opcion-descripcion">{o.descripcion}</span>
                {!o.puedeCapturar ? <span className="etiqueta">Sólo consulta</span> : null}
              </Link>
            ))}
          </nav>
        )}

        <section className="tarjeta datos-cuenta">
          <h2>Tu cuenta</h2>
          <div className="acciones-fila">
            <Link className="boton secundario" href="/cuenta" prefetch={false}>
              Ver detalle de permisos
            </Link>
            <Link className="boton secundario" href="/privacidad" prefetch={false}>
              Aviso de privacidad
            </Link>
          </div>
        </section>

        <div style={{ marginTop: 24 }}>
          <LogoutButton userId={auth.userId} />
        </div>
      </main>
    </>
  );
}
