import { createShowingHandler, listShowingsHandler } from '@/lib/handlers';
import { realDeps } from '@/lib/server-deps';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = (req: Request) => listShowingsHandler(req, realDeps());
export const POST = (req: Request) => createShowingHandler(req, realDeps());
