import Link from "next/link";
import { VERSION_AVISO } from "@/lib/privacidad/reconocimiento";

/**
 * AVISO DE PRIVACIDAD — BORRADOR SUJETO A REVISIÓN JURÍDICA.
 *
 * Esta página describe con exactitud lo que la aplicación hace con los datos
 * (eso sí lo sabemos) y deja marcados, sin inventarlos, los elementos que
 * debe fijar la revisión jurídica: responsable del tratamiento, domicilio,
 * fundamento, plazos de conservación y medios para ejercer derechos.
 * No afirma afiliación ni acreditación ante el INE.
 */
export const metadata = { title: "Aviso de privacidad (borrador) · Mi comunidad late" };

const PENDIENTE = (que: string) => <mark className="por-definir">[{que}: por definir en revisión jurídica]</mark>;

export default function PrivacidadPage() {
  return (
    <main className="documento">
      <p>
        <Link href="/inicio" prefetch={false} className="boton-atras">
          ← Volver
        </Link>
      </p>
      <h1>Aviso de privacidad</h1>
      <p className="aviso grave">
        <strong>Borrador sujeto a revisión jurídica.</strong> Versión {VERSION_AVISO}. Los elementos marcados como «por definir» no han sido establecidos por esta aplicación ni por quien la desarrolló; deben fijarlos las personas responsables antes de usarse con el público.
      </p>

      <h2>Quién es responsable</h2>
      <p>Responsable del tratamiento: {PENDIENTE("denominación o nombre del responsable")}. Domicilio: {PENDIENTE("domicilio")}. Medio de contacto para privacidad: {PENDIENTE("correo o medio")}.</p>
      <p>
        Esta aplicación es una herramienta interna de registro de la organización que la opera. <strong>No está afiliada al Instituto Nacional Electoral (INE) ni acreditada por él.</strong> Registrar a una persona aquí no la acredita como representante ante ninguna autoridad electoral: el registro es una candidatura provisional de la organización.
      </p>

      <h2>Qué datos se recaban</h2>
      <ul>
        <li>
          <strong>De la persona registrada:</strong> nombre completo, clave de elector, sección electoral, y de forma opcional el domicilio tal como aparece en la credencial (puede marcarse como «no presente» o «ilegible»). Si la persona lo autoriza, la fotografía del frente de su credencial para votar.
        </li>
        <li>
          <strong>De los vínculos (personas con las que trabaja quien captura):</strong> nombre completo y teléfono.
        </li>
        <li>
          <strong>De quien captura:</strong> su cuenta de acceso, la fecha y hora de cada registro, el módulo (promoción o defensa del voto), la sección o casilla a la que corresponde y una descripción técnica del dispositivo (navegador), sin ubicación GPS.
        </li>
      </ul>
      <p>La lectura automática de la credencial (OCR) envía la imagen a un servicio de reconocimiento de texto a través de los servidores del proyecto; esa imagen se usa para proponer los datos y no se conserva por el hecho de leerla. La persona que captura revisa y confirma los datos antes de guardarlos.</p>

      <h2>Para qué se usan</h2>
      <p>Para organizar la promoción del voto por sección y la defensa del voto (representantes generales y de casilla) de la organización: saber qué posiciones están cubiertas, quién las propone y con qué evidencia. Finalidad adicional o distinta: {PENDIENTE("finalidades adicionales, si las hay")}.</p>

      <h2>Dónde se almacenan</h2>
      <ul>
        <li>
          <strong>Servidores del proyecto</strong> (base de datos y almacenamiento de archivos de Supabase, proyecto operado por el responsable). Las fotografías se guardan en un depósito privado, en una ruta que asigna el servidor y a la que esta aplicación no puede leer de vuelta; sólo el personal autorizado del responsable puede acceder por los medios que éste defina.
        </li>
        <li id="datos-locales">
          <strong>Este teléfono (temporalmente).</strong> Mientras una captura no ha sido recibida por el servidor, su borrador y, si se autorizó, los bytes de la fotografía se guardan en el almacenamiento del navegador (IndexedDB), separados por cuenta y <strong>sin cifrado adicional de la aplicación</strong>: la protección es la del navegador y la del bloqueo del propio teléfono. También existe una copia síncrona del borrador en edición (sessionStorage) que muere con la pestaña. En cuanto el servidor acusa la captura, los datos personales se borran del teléfono y queda un registro técnico sin datos personales (identificador, estado, fecha) durante unos minutos; los bytes de la fotografía se borran en cuanto el servidor la confirma o la rechaza y su registro técnico se retira al día siguiente. Cerrar sesión no destruye capturas pendientes: quedan protegidas por cuenta hasta que se envíen o hasta que la persona capturista las borre expresamente desde «Tu cuenta». Política completa en <code>docs/POLITICA_DATOS_LOCALES.md</code>.
        </li>
      </ul>

      <h2>Cuánto tiempo se conservan en el servidor</h2>
      <p>{PENDIENTE("plazo de conservación de datos personales y fotografías en el servidor, y criterio de supresión")}. Esta aplicación no borra datos del servidor.</p>

      <h2>Con quién se comparten</h2>
      <p>Con los proveedores tecnológicos que alojan el servicio (Supabase) y el servicio de reconocimiento de texto para la lectura de credenciales, en calidad de encargados. Otras transferencias: {PENDIENTE("transferencias y su fundamento")}.</p>

      <h2>Derechos de la persona</h2>
      <p>La persona puede solicitar acceso, rectificación, cancelación u oposición respecto de sus datos conforme a la legislación aplicable, por el medio: {PENDIENTE("procedimiento y medio para ejercer derechos ARCO")}. Fundamento legal del tratamiento: {PENDIENTE("fundamento")}.</p>

      <h2>Cómo se informa y se recaba el consentimiento</h2>
      <p>
        Quien captura confirma en esta aplicación, una vez por teléfono, que leyó este aviso y que lo informará a cada persona. Para conservar la fotografía de la credencial, marca en cada captura que la persona fue informada y está de acuerdo. <strong>Esa marca se registra en el teléfono junto con la fotografía; las RPC actuales no la transmiten como un registro de consentimiento independiente</strong>, así que en el servidor no existe una constancia separada del consentimiento, sólo la fotografía y su captura. {PENDIENTE("si se requiere consentimiento expreso por escrito o adicional, su forma y dónde debe constar")}.
      </p>

      <h2>Cambios a este aviso</h2>
      <p>Cada versión del aviso lleva un identificador. Cuando cambie, la aplicación volverá a pedir a quien captura que lo lea antes de registrar a alguien.</p>
    </main>
  );
}
