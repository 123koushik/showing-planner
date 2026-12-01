import { deleteShowingHandler } from '@/lib/handlers';
import { realDeps } from '@/lib/server-deps';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return deleteShowingHandler((await params).id, realDeps());
}
