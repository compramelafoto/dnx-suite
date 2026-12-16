/**
 * Qué herramientas de escritura ofrece el conector con Claude (etapa 2).
 *
 * Salen del DNX Bot (mismas reglas, mismos resúmenes) más las nuevas de `crear-album.ts`.
 * Perfil: `actualizar_perfil` y `actualizar_precios_por_defecto` del bot (nunca datos de cobro).
 * Mercado Pago sólo se consulta: se conecta desde el panel (OAuth en el navegador).
 * `preparar_recordatorio` sólo deja un borrador: el envío lo aprueba el fotógrafo en su panel.
 * Quedan AFUERA a propósito las que mandan mensajes o correos a terceros (invitar a la escuela,
 * avisar a las familias, reenviar el enlace de descarga): el conector nunca les escribe a
 * los compradores. Ver `NOMBRES_EXCLUIDOS`.
 */
import type { BotTool } from "@repo/dnx-bot";
import { albumTools } from "@/lib/bot/herramientas/album";
import { packTools } from "@/lib/bot/herramientas/packs";
import { escolarTools } from "@/lib/bot/escolar/herramientas";
import { crearAlbumTool, guiaCrearAlbumTool, regaloPorImpresaTool } from "./crear-album";
import { prepararRecordatorioTool } from "./recordatorio";
import { estadoMercadoPagoTool, guiaArmarPerfilTool, verMiPerfilTool } from "./perfil";
import { perfilTools } from "@/lib/bot/herramientas/perfil";
import { lecturaTools } from "@/lib/bot/herramientas/lectura";
import { interesadosDeps, interesadosDelAlbumTool, prepararAvisoTool } from "./interesados";
import { buscarFotoTool, buscarPedidosTool, masDeps, pedirAyudaTool, verPedidoTool } from "./pedidos-fotos-soporte";
import type { McpBotTool } from "./puente";
import { NOMBRES_CONECTOR, NOMBRES_QUE_MODIFICAN, TITULOS } from "./nombres";

export function catalogoEscritura(): McpBotTool[] {
  const todas: BotTool[] = [
    guiaCrearAlbumTool(),
    crearAlbumTool(),
    regaloPorImpresaTool(),
    prepararRecordatorioTool(),
    guiaArmarPerfilTool(),
    verMiPerfilTool(),
    estadoMercadoPagoTool(),
    ...perfilTools,
    buscarPedidosTool(masDeps),
    verPedidoTool(masDeps),
    buscarFotoTool(masDeps),
    pedirAyudaTool(masDeps),
    interesadosDelAlbumTool(interesadosDeps),
    prepararAvisoTool(interesadosDeps),
    // Del bot sólo se toma ver_tutoriales: su ver_pedido muestra el correo del comprador.
    ...lecturaTools.filter((t) => t.name === "ver_tutoriales"),
    ...albumTools,
    ...packTools,
    ...escolarTools,
  ];
  const porNombre = new Map(todas.map((t) => [t.name, t]));
  return NOMBRES_CONECTOR.map((name) => {
    const tool = porNombre.get(name);
    if (!tool) throw new Error(`Falta la herramienta ${name} para el conector`);
    return { tool, titulo: TITULOS[name], destructiva: NOMBRES_QUE_MODIFICAN.has(name) };
  });
}
