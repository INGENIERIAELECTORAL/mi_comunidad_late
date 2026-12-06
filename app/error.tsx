"use client";

/**
 * Último recurso dentro del layout. Sin trazas ni mensajes técnicos: la persona
 * sólo necesita saber que puede volver a intentar sin haber perdido su trabajo.
 */
export default function ErrorPantalla({ reset }: { error: Error; reset: () => void }) {
  return (
    <main>
      <h1>Algo salió mal</h1>
      <div className="aviso grave" role="alert">
        Esta pantalla tuvo un error. Lo que ya guardaste en este teléfono sigue ahí.
      </div>
      <button type="button" className="boton" onClick={() => reset()}>
        Volver a intentar
      </button>
    </main>
  );
}
