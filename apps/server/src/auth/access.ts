import { and, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { documents, documentCollaborators } from '../db/schema.js';

export type DocRole = 'owner' | 'editor';

/**
 * Resolves the caller's role on a document.
 * Returns null if the doc doesn't exist or the caller has no access.
 */
export async function getDocAccess(userId: string, docId: string): Promise<DocRole | null> {
  const [doc] = await db
    .select({ ownerId: documents.ownerId })
    .from(documents)
    .where(eq(documents.id, docId))
    .limit(1);
  if (!doc) return null;
  if (doc.ownerId === userId) return 'owner';

  const [collab] = await db
    .select({ role: documentCollaborators.role })
    .from(documentCollaborators)
    .where(
      and(eq(documentCollaborators.documentId, docId), eq(documentCollaborators.userId, userId)),
    )
    .limit(1);

  if (!collab) return null;
  return collab.role === 'owner' ? 'owner' : 'editor';
}
