// raxi-creation — read-only, PUBLIC-only MCP server over Raxi HQ (staging).
// Chain per https://supabase.com/docs/guides/ai-tools/byo-mcp (consulted 2026-11-29):
// withOAuthProtectedResource serves OAuth discovery and the WWW-Authenticate on 401s;
// withSupabase({ auth: 'user' }) verifies the user's token and hands over a client scoped to them (RLS).
import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createMcpHandler, McpServer } from 'npm:@modelcontextprotocol/server@^2.0.0';
import { pipeline } from 'npm:@supabase/middleware@1';
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@1';
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { z } from 'npm:zod@4.3.6';
import { createTools } from './tools.ts';
import { makeMcpDeps, type QueryClient } from './deps.ts';
import { createReducer, type ImageLib } from './image.ts';
import { lazyTools, registerAll, SERVER_INSTRUCTIONS, toolDefinitions } from './registry.ts';

// Service credential exists only in the managed Edge runtime; it is never returned or logged. It is used only for
// the RLS-confirmed download, the month-spend RPC and the audit insert (see deps.ts).
const service = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
// ImageScript's Deno (WASM) build, imported only when ver_foto first needs it: if it fails, only ver_foto fails.
const reduce = createReducer(async () => (await import('https://deno.land/x/imagescript@1.3.0/mod.ts')) as unknown as ImageLib);
Deno.serve(
  pipeline([withOAuthProtectedResource(), withSupabase({ auth: 'user' })], async (req: Request, { supabase }) => {
    const token = /^Bearer\s+(\S+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1] ?? '';
    // withSupabase already rejected invalid tokens. User and workspace are resolved only when a tool runs.
    const tools = lazyTools(async () => {
      const { data: who, error: whoError } = await supabase.auth.getUser(token);
      if (whoError || !who.user || who.user.is_anonymous) return 'Sesión no válida. Vuelve a conectar Raxi HQ.';
      // (owner_user_id, slug) is unique in raxi_workspaces, so maybeSingle never sees two rows.
      const { data: wsRow, error: wsError } = await supabase.from('raxi_workspaces').select('id').eq('owner_user_id', who.user.id).eq('slug', 'raxi-hq').maybeSingle();
      if (wsError) throw new Error('workspace');
      if (!wsRow) return 'No tienes acceso a Raxi HQ.';
      return createTools(makeMcpDeps({
        user: supabase as unknown as QueryClient, server: service as unknown as QueryClient,
        userId: who.user.id, workspaceId: wsRow.id as string, reduce,
      }));
    });
    const handler = createMcpHandler(() => {
      const server = new McpServer({ name: 'raxi-creation', version: '1.0.0' }, { instructions: SERVER_INSTRUCTIONS });
      registerAll(server as never, toolDefinitions(z), tools);
      return server;
    });
    return handler.fetch(req);
  }),
);
