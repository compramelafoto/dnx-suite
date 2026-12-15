/**
 * Puente entre las herramientas de DNX Bot (`BotTool`) y el conector MCP.
 *
 * Así el conector reutiliza exactamente las mismas reglas que el bot del panel (dueño del álbum,
 * precios mínimos, eventos con precio fijado por el organizador, etc.) sin copiarlas.
 *
 * Las de escritura funcionan en dos pasos, porque MCP no guarda estado entre llamadas:
 *   1. Sin `confirmar`: se arma el resumen (`describe` del bot) y NO se cambia nada. La respuesta
 *      trae un `codigo` que resume los datos exactos de ese resumen.
 *   2. Con `confirmar: true` y ese `codigo`: se vuelve a validar y recién ahí se ejecuta (`run`).
 * Si los datos cambiaron entre un paso y otro, el código no coincide y no se hace nada.
 * El código no es un secreto: sólo garantiza que lo que se ejecuta es lo que se le mostró al fotógrafo.
 */
import { createHash } from "node:crypto";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { BotActor, BotTool } from "@repo/dnx-bot";
import { z } from "zod";

export type ToolResult = { content: Array<{ type: "text"; text: string }>; isError?: boolean };

const ok = (text: string): ToolResult => ({ content: [{ type: "text", text }] });
const fail = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });

/** Una herramienta del catálogo del conector y si su efecto no se puede deshacer. */
export type McpBotTool = { tool: BotTool; destructiva: boolean; titulo?: string };

export type PuenteContext = {
  actor: BotActor;
  /** El token trae el permiso de escritura (el fotógrafo lo tildó al conectar). */
  canWrite: boolean;
  issuer: string;
};

export const SIN_PERMISO_ESCRITURA = (issuer: string) =>
  [
    "Tu conexión con ComprameLaFoto es sólo de lectura, así que no puedo hacer cambios.",
    "Para habilitarlos: en Claude, andá a Configuración → Conectores → ComprameLaFoto, desconectalo y volvé a conectarlo.",
    `En la pantalla de ComprameLaFoto (${issuer}/conectar/claude) dejá tildada la opción «También puede crear y cambiar álbumes por vos» y tocá Permitir.`,
  ].join(" ");

const CODIGO_DISTINTO =
  "No hice nada: los datos no coinciden con el resumen que le mostraste al fotógrafo. Pedí el resumen de nuevo (sin `confirmar`) y volvé a preguntarle.";

const PASOS =
  " Funciona en dos pasos: primero llamala sin `confirmar` y te devuelve un resumen sin cambiar nada; mostráselo al fotógrafo con tus palabras y preguntale si lo hacés. Sólo si dice que sí, llamala de nuevo con los mismos datos, `confirmar: true` y el `codigo` del resumen.";

/** JSON con las claves ordenadas: el mismo pedido da siempre el mismo texto. */
function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export function codigoDeConfirmacion(tool: string, input: unknown, userId: number): string {
  return createHash("sha256").update(`${tool}|${userId}|${stableJson(input)}`).digest("hex").slice(0, 10);
}

/** Los errores de `describe` del bot son textos pensados para la persona; si no, uno genérico. */
function mensajeDeError(err: unknown, generico: string): string {
  const m = err instanceof Error ? err.message : "";
  return m && m.length <= 300 && !/prisma|sql|ECONN|undefined/i.test(m) ? m : generico;
}

function shapeOf(schema: z.ZodType): z.ZodRawShape {
  const s = schema as unknown as { shape?: z.ZodRawShape };
  if (!s.shape) throw new Error("La herramienta del bot tiene que usar un objeto como entrada");
  return s.shape;
}

type Handler = (args: Record<string, unknown>) => Promise<ToolResult>;
/** `server.registerTool`, ya envuelto para que un error inesperado no llegue crudo al cliente. */
export type Register = (name: string, config: Record<string, unknown>, handler: Handler) => unknown;

const ERROR_GENERICO = "Hubo un problema al hacer el cambio en ComprameLaFoto. Probá de nuevo en un rato.";

export function registerBotTools(register: Register, items: McpBotTool[], ctx: PuenteContext): void {
  const { actor } = ctx;
  for (const { tool, destructiva, titulo } of items) {
    const title = titulo ?? tool.name.replace(/_/g, " ");
    const shape = shapeOf(tool.input);

    if (tool.kind === "read") {
      register(
        tool.name,
        {
          title,
          description: tool.description,
          inputSchema: shape,
          annotations: { readOnlyHint: true, openWorldHint: false },
        },
        async (args) => {
          const parsed = tool.input.safeParse(args ?? {});
          if (!parsed.success) return fail("Los datos no son válidos.");
          const r = await tool.run(parsed.data, actor);
          if (!r.ok) return fail(r.message);
          return ok(r.data === undefined ? r.message : `${r.message}\n${JSON.stringify(r.data)}`);
        },
      );
      continue;
    }

    register(
      tool.name,
      {
        title,
        description: tool.description + PASOS,
        inputSchema: {
          ...shape,
          confirmar: z.boolean().optional().describe("true sólo después de que el fotógrafo dijo que sí al resumen"),
          codigo: z.string().max(40).optional().describe("El código que vino en el resumen"),
        },
        annotations: { readOnlyHint: false, destructiveHint: destructiva, idempotentHint: false, openWorldHint: false },
      },
      async (args) => {
        if (!ctx.canWrite) return fail(SIN_PERMISO_ESCRITURA(ctx.issuer));
        const { confirmar, codigo, ...resto } = args ?? {};
        const parsed = tool.input.safeParse(resto);
        if (!parsed.success) return fail("Los datos no son válidos. Revisalos y pedí el resumen de nuevo.");

        let input: unknown = parsed.data;
        let resumen: string;
        try {
          if (tool.prepare) input = await tool.prepare(input, actor);
          resumen = await tool.describe!(input, actor);
        } catch (err) {
          return fail(mensajeDeError(err, ERROR_GENERICO));
        }
        const esperado = codigoDeConfirmacion(tool.name, input, actor.userId);

        if (confirmar !== true) {
          return ok(
            [
              `RESUMEN (todavía no se cambió nada): ${resumen}`,
              "",
              `Mostrale esto al fotógrafo y preguntale si lo hacés. Si dice que sí, llamá de nuevo a ${tool.name} con los mismos datos, confirmar: true y codigo: "${esperado}".`,
            ].join("\n"),
          );
        }
        if (codigo !== esperado) return fail(CODIGO_DISTINTO);

        const r = await tool.run(input, actor);
        return r.ok ? ok(r.message) : fail(r.message);
      },
    );
  }
}
