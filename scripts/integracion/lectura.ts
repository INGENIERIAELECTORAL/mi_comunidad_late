import { randomUUID } from "node:crypto";
import { entrar, escribirInforme, imprimir, leerConfig, medir, type Fila } from "@/scripts/integracion/comun";
import { avanceResumenPromocion, catalogoTerritorial, estadoCapturasPromocion, inicio as rpcInicio, seccionEstadoPromocion, vinculosSnapshot } from "@/lib/api/public";
import { catalogoSegmento, catalogoVersion, estadoCapturasDefensa, zonaDetalle, zonas } from "@/lib/api/defensa";
import { tieneAmbitoPromocion } from "@/lib/permisos/ambito-promocion";
import { opcionesTerritorioDefensa } from "@/lib/permisos/ambito-defensa";
import { ALMOLOYA, numeroSeccion } from "@/lib/territorio/almoloya";

/**
 * F2 · COMPROBACIONES DE SÓLO LECTURA contra el proyecto real, con una cuenta
 * de pruebas autorizada. No escribe nada: ni capturas, ni vínculos, ni fotos.
 *
 *   npm run integracion:lectura
 *
 * Cada RPC pasa por el MISMO validador zod de la aplicación; un cuerpo que no
 * cuadre con el contrato instalado aparece como FALLO:RESPUESTA_INVALIDA y es
 * exactamente lo que habría que corregir en el frontend.
 */
async function main() {
  const cfg = leerConfig();
  if ("faltan" in cfg) {
    console.error("No se puede ejecutar: faltan variables en .env.local →", cfg.faltan.join(", "));
    console.error("Ver .env.example (sección «pruebas de integración REAL»).");
    process.exit(2);
  }
  const filas: Fila[] = [];
  const notas: string[] = ["Sólo lectura: ninguna RPC de escritura se invocó.", "Los validadores son los de la aplicación (lib/schemas/*)."];
  const comprobar = (paso: string, rpc: string, correcto: boolean, detalle: string) => {
    filas.push({ paso, rpc, resultado: correcto ? "OK" : "FALLO", ms: 0, detalle });
  };

  let sesion;
  const t0 = Date.now();
  try {
    sesion = await entrar(cfg);
    filas.push({ paso: "Auth", rpc: "auth/v1/token (password)", resultado: "OK", ms: Date.now() - t0, detalle: "JWT obtenido con clave publicable" });
  } catch (e) {
    filas.push({ paso: "Auth", rpc: "auth/v1/token (password)", resultado: "FALLO", ms: Date.now() - t0, detalle: e instanceof Error ? e.message : "error" });
    imprimir(filas);
    console.error(escribirInforme("lectura", "Integración real — lectura (Auth falló)", filas, notas));
    process.exit(1);
  }
  const { puerto, userId, supabase } = sesion;

  const inicio = await medir(filas, "captura_inicio", "public.captura_inicio", () => rpcInicio(puerto), (i) => `permisos=${i.permisos.length} territorio=${i.territorio.activa?.codigo ?? "—"} modelo=${i.promocion.modelo ?? "—"} plantilla=${i.promocion.plantilla_activa ?? "—"} metas=${i.promocion.metas?.length ?? 0} vinculos_version=${i.vinculos_version}`);
  if (!inicio) {
    imprimir(filas);
    console.error(escribirInforme("lectura", "Integración real — lectura (captura_inicio falló)", filas, notas));
    process.exit(1);
  }
  const version = inicio.territorio.activa?.version_id;
  comprobar("Modelo y territorio de Almoloya", "public.captura_inicio",
    inicio.promocion.modelo === "ALMOLOYA_V1" && inicio.territorio.activa?.entidad === ALMOLOYA.entidad,
    `modelo=${inicio.promocion.modelo ?? "—"} entidad=${inicio.territorio.activa?.entidad ?? "—"}`);

  await medir(filas, "Vínculos", "public.captura_vinculos_snapshot", () => vinculosSnapshot(puerto, null), (v) => (v.sin_cambios ? `version=${v.version} sin_cambios` : `version=${v.version} vinculos=${v.vinculos.length} (nombres no impresos)`));
  await medir(filas, "Acuse Promoción (id inexistente)", "public.captura_estado", () => estadoCapturasPromocion(puerto, [randomUUID()]), (r) => `capturas=${r.capturas.length} (esperado 0)`);

  const { municipio, distritoLocal: distrito, secciones } = ALMOLOYA;
  if (tieneAmbitoPromocion(inicio) && version !== undefined) {
    const cat = await medir(filas, `Catálogo territorial (mun ${municipio}, DL ${distrito})`, "public.captura_catalogo_territorial", () => catalogoTerritorial(puerto, { p_modulo: "PROMOCION", p_version_id: version, p_municipio_clave: municipio, p_distrito_local: distrito }), (c) => `secciones=${c.secciones.length}`);
    const numeros = cat?.secciones.map((s) => s[1]).sort((a, b) => a - b) ?? [];
    comprobar("Cinco secciones de Almoloya", "public.captura_catalogo_territorial",
      numeros.length === secciones.length && numeros.every((n, i) => n === secciones[i]), numeros.map(numeroSeccion).join(", "));
    for (const [id, numero] of cat?.secciones ?? []) {
      await medir(filas, `Estado de sección ${numeroSeccion(numero)}`, "public.promocion_seccion_estado", () => seccionEstadoPromocion(puerto, id), (s) => `fuente=${s.fuente} puestos=${s.resumen.posiciones_cubiertas}/${s.resumen.posiciones_previstas}`);
    }
    const avance = await medir(filas, "Avance TOTAL", "public.promocion_avance_resumen", () => avanceResumenPromocion(puerto, "TOTAL"), (a) => `fuente=${a.fuente} secciones=${a.secciones.length} puestos=${a.total.cubiertas}/${a.total.previstas}`);
    if (avance) comprobar("Metas municipales de Promoción", "public.promocion_avance_resumen",
      avance.total.enlaces_meta === 45 && avance.total.rfv_meta === 450 && avance.total.familiares_meta === 2250 && avance.total.previstas === 2745,
      `enlaces=${avance.total.enlaces_meta} RFV=${avance.total.rfv_meta} familiares=${avance.total.familiares_meta}`);
  } else comprobar("Permisos de Promoción en Almoloya", "public.captura_inicio", false, "Sin ámbito o versión territorial");

  if (opcionesTerritorioDefensa(inicio).distritos.includes(distrito)) {
    const v = await medir(filas, "Versión organizativa", "defensa_api.get_catalogo_version", () => catalogoVersion(puerto), (c) => `org_version=${c.org_version_id} codigo=${c.codigo} cupos=${c.reglas?.cupos.length ?? 0} territorio_compatible=${c.territorio_compatible}`);
    const params = { p_cuenta_id: inicio.cuenta.cuenta_id, p_distrito_local: distrito, p_municipio_ine: municipio };
    const pag = await medir(filas, `Zonas DL ${distrito}`, "defensa_api.get_zonas", () => zonas(puerto, { ...params, p_despues_de: null, p_limite: 50 }), (z) => `zonas=${z.zonas.length} siguiente=${z.siguiente ?? "—"} org_version=${z.org_version_id}`);
    for (const zona of pag?.zonas ?? []) {
      await medir(filas, `Detalle zona ${zona.clave_rg}`, "defensa_api.get_zona_detalle", () => zonaDetalle(puerto, { p_cuenta_id: params.p_cuenta_id, p_zona_uid: zona.zona_uid }), (d) => `ambito_completo=${d.ambito_completo} secciones=${d.secciones.length} casillas=${d.secciones.reduce((n, s) => n + s.casillas.length, 0)}`);
    }
    const seg = await medir(filas, `Segmento DL ${distrito}`, "defensa_api.get_catalogo_segmento", () => catalogoSegmento(puerto, params), (sg) => `zonas=${sg.zonas.length} secciones=${sg.zonas.reduce((n, z) => n + (z.secciones?.length ?? 0), 0)} casillas=${sg.zonas.reduce((n, z) => n + z.casillas.length, 0)} org_version=${sg.org_version_id}`);
    if (seg && pag && v) {
      const claves = new Set(seg.zonas.map((z) => z.clave_rg));
      const uids = new Set(seg.zonas.map((z) => z.zona_uid));
      comprobar("Dos zonas RG con la misma versión", "defensa_api.get_catalogo_segmento",
        claves.size === 2 && claves.has("D29-RG1") && claves.has("D29-RG2") && pag.zonas.length === 2 &&
        pag.zonas.every((z) => uids.has(z.zona_uid)) && seg.org_version_id === pag.org_version_id && pag.org_version_id === v.org_version_id,
        [...claves].join(", "));
    }
    await medir(filas, "Acuse Defensa (id inexistente)", "defensa_api.estado_capturas", () => estadoCapturasDefensa(puerto, [randomUUID()]), (r) => `filas=${r.length} (esperado 0)`);
  } else comprobar("Permisos de Defensa en Almoloya", "public.captura_inicio", false, "Sin ámbito municipal");

  await supabase.auth.signOut();
  notas.push(`Usuario de pruebas: ${userId.slice(0, 8)}… (sólo prefijo).`);
  imprimir(filas);
  const ruta = escribirInforme("lectura", "Integración real — comprobaciones de lectura", filas, notas);
  console.info(`\nInforme: ${ruta}`);
  process.exit(filas.some((f) => f.resultado === "FALLO") ? 1 : 0);
}

void main();
