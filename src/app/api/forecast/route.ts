import { forecastHandler } from '@/lib/handlers';
import { realDeps } from '@/lib/server-deps';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export const GET = (req: Request) => forecastHandler(req, realDeps());
