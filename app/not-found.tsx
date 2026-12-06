import Link from "next/link";

export default function NotFound() {
  return (
    <main>
      <h1>Esta pantalla no existe</h1>
      <p className="pista">Puede que el enlace sea viejo. Vuelve al inicio.</p>
      <Link className="boton" href="/inicio" prefetch={false}>
        Ir al inicio
      </Link>
    </main>
  );
}
