/**
 * Pantalla de espera con texto real de lo que ocurre. Nunca un porcentaje
 * inventado: el progreso se expresa por etapas con nombre.
 */
export function Cargando({ texto }: { texto: string }) {
  return (
    <main>
      <div className="estado-proceso" role="status" aria-live="polite">
        <span className="indicador" aria-hidden="true" />
        <span>{texto}</span>
      </div>
    </main>
  );
}
