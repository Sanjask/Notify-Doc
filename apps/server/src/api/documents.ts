import type { FastifyInstance } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import { nanoid } from 'nanoid';
import { db } from '../db/client.js';
import { documents, documentCollaborators } from '../db/schema.js';
import { getUserIdFromRequest } from '../auth/session.js';
import { getDocAccess } from '../auth/access.js';
import { config } from '../config.js';

interface PatchBody {
  title?: string;
}

interface JoinBody {
  token?: string;
}

function buildShareUrl(docId: string, token: string): string {
  return `${config.webUrl}/doc/${docId}?share=${token}`;
}

export async function registerDocumentRoutes(fastify: FastifyInstance): Promise<void> {
  fastify.get('/api/documents', async (request, reply) => {
    const userId = getUserIdFromRequest(request);
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const owned = await db
      .select({
        id: documents.id,
        title: documents.title,
        updatedAt: documents.updatedAt,
      })
      .from(documents)
      .where(eq(documents.ownerId, userId))
      .orderBy(desc(documents.updatedAt));

    const shared = await db
      .select({
        id: documents.id,
        title: documents.title,
        updatedAt: documents.updatedAt,
      })
      .from(documentCollaborators)
      .innerJoin(documents, eq(documents.id, documentCollaborators.documentId))
      .where(eq(documentCollaborators.userId, userId))
      .orderBy(desc(documents.updatedAt));

    return [
      ...owned.map((d) => ({ ...d, role: 'owner' as const })),
      ...shared.map((d) => ({ ...d, role: 'editor' as const })),
    ];
  });

  fastify.post('/api/documents', async (request, reply) => {
    const userId = getUserIdFromRequest(request);
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const [inserted] = await db
      .insert(documents)
      .values({ id: nanoid(10), ownerId: userId })
      .returning({
        id: documents.id,
        title: documents.title,
        updatedAt: documents.updatedAt,
      });

    if (!inserted) return reply.code(500).send({ error: 'Failed to create' });
    return { ...inserted, role: 'owner' as const };
  });

  fastify.get<{ Params: { id: string } }>('/api/documents/:id', async (request, reply) => {
    const userId = getUserIdFromRequest(request);
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const role = await getDocAccess(userId, request.params.id);
    if (!role) return reply.code(404).send({ error: 'Not found' });

    const [row] = await db
      .select({
        id: documents.id,
        title: documents.title,
        updatedAt: documents.updatedAt,
        shareToken: documents.shareToken,
      })
      .from(documents)
      .where(eq(documents.id, request.params.id))
      .limit(1);
    if (!row) return reply.code(404).send({ error: 'Not found' });

    return {
      id: row.id,
      title: row.title,
      updatedAt: row.updatedAt,
      role,
      shareUrl: role === 'owner' && row.shareToken ? buildShareUrl(row.id, row.shareToken) : null,
    };
  });

  fastify.patch<{ Params: { id: string }; Body: PatchBody }>(
    '/api/documents/:id',
    async (request, reply) => {
      const userId = getUserIdFromRequest(request);
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const role = await getDocAccess(userId, request.params.id);
      if (!role) return reply.code(404).send({ error: 'Not found' });

      const { title } = request.body ?? {};
      if (typeof title !== 'string' || title.length === 0 || title.length > 200) {
        return reply.code(400).send({ error: 'Invalid title' });
      }

      const [updated] = await db
        .update(documents)
        .set({ title, updatedAt: new Date() })
        .where(eq(documents.id, request.params.id))
        .returning({
          id: documents.id,
          title: documents.title,
          updatedAt: documents.updatedAt,
        });

      if (!updated) return reply.code(404).send({ error: 'Not found' });
      return updated;
    },
  );

  fastify.post<{ Params: { id: string } }>('/api/documents/:id/share', async (request, reply) => {
    const userId = getUserIdFromRequest(request);
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const role = await getDocAccess(userId, request.params.id);
    if (role !== 'owner') return reply.code(403).send({ error: 'Not the owner' });

    const [existing] = await db
      .select({ shareToken: documents.shareToken })
      .from(documents)
      .where(eq(documents.id, request.params.id))
      .limit(1);

    let token = existing?.shareToken ?? null;
    if (!token) {
      token = nanoid(24);
      await db
        .update(documents)
        .set({ shareToken: token })
        .where(eq(documents.id, request.params.id));
    }

    return { shareUrl: buildShareUrl(request.params.id, token) };
  });

  fastify.delete<{ Params: { id: string } }>('/api/documents/:id/share', async (request, reply) => {
    const userId = getUserIdFromRequest(request);
    if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

    const role = await getDocAccess(userId, request.params.id);
    if (role !== 'owner') return reply.code(403).send({ error: 'Not the owner' });

    await db.transaction(async (tx) => {
      await tx
        .update(documents)
        .set({ shareToken: null })
        .where(eq(documents.id, request.params.id));
      await tx
        .delete(documentCollaborators)
        .where(eq(documentCollaborators.documentId, request.params.id));
    });

    return { ok: true };
  });

  fastify.post<{ Params: { id: string }; Body: JoinBody }>(
    '/api/documents/:id/join',
    async (request, reply) => {
      const userId = getUserIdFromRequest(request);
      if (!userId) return reply.code(401).send({ error: 'Not authenticated' });

      const { token } = request.body ?? {};
      if (!token) return reply.code(400).send({ error: 'Missing token' });

      const [doc] = await db
        .select({ id: documents.id, ownerId: documents.ownerId, shareToken: documents.shareToken })
        .from(documents)
        .where(eq(documents.id, request.params.id))
        .limit(1);
      if (!doc) return reply.code(404).send({ error: 'Not found' });
      if (doc.shareToken !== token) {
        return reply.code(403).send({ error: 'Invalid or revoked share link' });
      }
      // Owner doesn't need a collaborator row on their own doc.
      if (doc.ownerId === userId) return { ok: true, role: 'owner' as const };

      await db
        .insert(documentCollaborators)
        .values({ documentId: doc.id, userId, role: 'editor' })
        .onConflictDoNothing();

      return { ok: true, role: 'editor' as const };
    },
  );
}
