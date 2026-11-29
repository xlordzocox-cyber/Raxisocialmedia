// raxi-creation — Tarea 2: esqueleto de prueba de vida del servidor MCP (solo lectura).
// Cadena según https://supabase.com/docs/guides/ai-tools/byo-mcp (consultado 2026-11-29):
// withOAuthProtectedResource sirve el descubrimiento OAuth y el WWW-Authenticate de los 401;
// withSupabase({ auth: 'user' }) verifica el token del usuario y entrega un cliente sujeto a RLS.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@^2.0.0';
import { pipeline } from 'npm:@supabase/middleware@1';
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@1';

Deno.serve(
  pipeline([withOAuthProtectedResource(), withSupabase({ auth: 'user' })], async (req: Request, { supabase }) => {
    const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1] ?? '';
    const handler = createMcpHandler(() => {
      const server = new McpServer(
        { name: 'raxi-creation', version: '0.1.0' },
        { instructions: 'Raxi HQ (staging). Solo lectura y solo contenido público.' },
      );
      server.registerTool(
        'whoami',
        { description: 'Devuelve el id del usuario de Raxi HQ que inició sesión.', annotations: { readOnlyHint: true } },
        async () => {
          const { data, error } = await supabase.auth.getUser(token);
          if (error || !data.user) throw new Error('Sesión no válida.');
          return { content: [{ type: 'text', text: data.user.id }] };
        },
      );
      return server;
    });
    return handler.fetch(req);
  }),
);
