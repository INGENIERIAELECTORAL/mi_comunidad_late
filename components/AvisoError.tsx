/**
 * Aviso de error para personas: título corto y qué hacer. Sin códigos SQL,
 * sin nombres de función, sin jerga.
 */
export function AvisoError({ titulo, mensaje }: { titulo: string; mensaje: string }) {
  return (
    <div className="aviso grave" role="alert">
      <strong>{titulo}</strong>
      <p style={{ margin: "6px 0 0" }}>{mensaje}</p>
    </div>
  );
}
