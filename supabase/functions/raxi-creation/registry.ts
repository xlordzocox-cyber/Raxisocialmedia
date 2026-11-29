// raxi-creation — the 5 MCP tools: names, Spanish descriptions, zod input schemas and the wiring to tools.ts.
// zod is injected (index.ts passes npm:zod@4.3.6, the tests the same version from node_modules), so this file has
// no Deno or npm imports. Schemas are z.object(...) as in https://supabase.com/docs/guides/ai-tools/byo-mcp
// (consulted 2026-11-29); z.object strips unknown keys, so a client can never smuggle a Storage path in.
import type { ToolResult } from './tools.ts';

export const SERVER_INSTRUCTIONS = 'Raxi HQ (staging). Solo lectura y solo contenido público.';

/** The slice of zod 4 used here. */
// deno-lint-ignore no-explicit-any
type Z = { object(shape: Record<string, unknown>): unknown; string(): any; number(): any; uuid(): any };
type Tools = {
  personajes(): Promise<ToolResult>;
  identidad(a: { personaje: string }): Promise<ToolResult>;
  fotos(a: { personaje?: string; limite?: number }): Promise<ToolResult>;
  ver_foto(a: { id: string }): Promise<ToolResult>;
  presupuesto(): Promise<ToolResult>;
};
export interface ToolDefinition {
  name: keyof Tools;
  config: { title: string; description: string; inputSchema: unknown; annotations: { readOnlyHint: true; destructiveHint: false; openWorldHint: false } };
  run(tools: Tools, args: Record<string, unknown>): Promise<ToolResult>;
}
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;

export function toolDefinitions(z: Z): ToolDefinition[] {
  const personaje = z.string().min(1).max(64);
  return [
    { name: 'personajes',
      config: { title: 'Personajes', description: 'Lista los personajes de Raxi HQ con la versión de identidad bloqueada de cada uno.', inputSchema: z.object({}), annotations: READ_ONLY },
      run: (t) => t.personajes() },
    { name: 'identidad',
      config: { title: 'Identidad', description: 'Devuelve el texto fijo de identidad bloqueado de un personaje y su versión.', inputSchema: z.object({ personaje: personaje.describe('Id del personaje, por ejemplo vesper-corvus.') }), annotations: READ_ONLY },
      run: (t, a) => t.identidad({ personaje: a.personaje as string }) },
    { name: 'fotos',
      config: { title: 'Fotos', description: 'Lista las tomas públicas recientes de Recrear: id, personaje, canal, estado, costo y fecha.',
        inputSchema: z.object({ personaje: personaje.optional().describe('Filtra por personaje.'), limite: z.number().int().min(1).max(20).optional().describe('Cuántas tomas, de 1 a 20 (10 por defecto).') }), annotations: READ_ONLY },
      run: (t, a) => t.fotos({ personaje: a.personaje as string | undefined, limite: a.limite as number | undefined }) },
    { name: 'ver_foto',
      config: { title: 'Ver foto', description: 'Muestra la imagen de una toma pública de Recrear, para revisarla (QA).', inputSchema: z.object({ id: z.uuid().describe('Id de la toma, tal como lo devuelve fotos.') }), annotations: READ_ONLY },
      run: (t, a) => t.ver_foto({ id: a.id as string }) },
    { name: 'presupuesto',
      config: { title: 'Presupuesto', description: 'Devuelve lo gastado este mes en generaciones frente al tope de $10.', inputSchema: z.object({}), annotations: READ_ONLY },
      run: (t) => t.presupuesto() },
  ];
}

/** Registers every definition on an McpServer (structural type, so tests pass a fake). */
export function registerAll(
  server: { registerTool(name: string, config: ToolDefinition['config'], cb: (args: Record<string, unknown>, extra: unknown) => Promise<ToolResult>): unknown },
  defs: ToolDefinition[],
  tools: Tools,
): void {
  for (const d of defs) server.registerTool(d.name, d.config, (args) => d.run(tools, args ?? {}));
}
