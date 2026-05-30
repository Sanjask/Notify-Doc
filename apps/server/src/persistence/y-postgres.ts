import { createRequire } from 'node:module';
import { eq, sql } from 'drizzle-orm';
import type * as YjsTypes from 'yjs';
import { db } from '../db/client.js';
import { documents, documentUpdates } from '../db/schema.js';

// Use the same Yjs CJS instance that y-websocket uses internally.
// An ESM `import * as Y from 'yjs'` loads dist/yjs.mjs — a different module
// instance than dist/yjs.cjs that y-websocket require()s. Two instances of
// Yjs in the same process break the internal instanceof checks and silently
// block cross-client sync. See https://github.com/yjs/yjs/issues/438.
const require = createRequire(import.meta.url);
const Y: typeof YjsTypes = require('yjs');
type YDoc = YjsTypes.Doc;

const COMPACTION_THRESHOLD = 100;
const SNAPSHOT_DEBOUNCE_MS = 5000;

const snapshotTimers = new Map<string, NodeJS.Timeout>();

/**
 * Called by y-websocket the first time a client connects to a doc. Loads the
 * snapshot + update log, then attaches an update listener that appends every
 * subsequent Yjs update to the log.
 *
 * Race note: y-websocket invokes bindState without awaiting it, so the first
 * client's sync handshake can race with this load. Yjs's CRDT semantics mean
 * the final doc state converges regardless, but the first sync may briefly
 * send partial state. A proper fix would gate sync on the load promise.
 */
export async function bindState(docName: string, ydoc: YDoc): Promise<void> {
  const [existing] = await db
    .select({ snapshot: documents.snapshot })
    .from(documents)
    .where(eq(documents.id, docName))
    .limit(1);

  // The WS upgrade gate rejects connections for non-existent docs, so by the
  // time bindState runs the documents row is guaranteed to exist.
  if (existing?.snapshot) {
    Y.applyUpdate(ydoc, existing.snapshot);
  }

  const updates = await db
    .select({ data: documentUpdates.data })
    .from(documentUpdates)
    .where(eq(documentUpdates.documentId, docName))
    .orderBy(documentUpdates.id);

  for (const u of updates) {
    Y.applyUpdate(ydoc, u.data);
  }

  ydoc.on('update', (update: Uint8Array) => {
    void appendUpdate(docName, update, ydoc);
  });
}

async function appendUpdate(docName: string, update: Uint8Array, ydoc: YDoc): Promise<void> {
  try {
    await db.insert(documentUpdates).values({ documentId: docName, data: update });

    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(documentUpdates)
      .where(eq(documentUpdates.documentId, docName));

    const logSize = row?.count ?? 0;
    if (logSize >= COMPACTION_THRESHOLD) {
      await compact(docName, ydoc);
    } else {
      scheduleSnapshot(docName, ydoc);
    }
  } catch (err) {
    console.error(`[persistence] append failed for ${docName}:`, err);
  }
}

function scheduleSnapshot(docName: string, ydoc: YDoc): void {
  const existing = snapshotTimers.get(docName);
  if (existing) clearTimeout(existing);
  snapshotTimers.set(
    docName,
    setTimeout(() => {
      snapshotTimers.delete(docName);
      void compact(docName, ydoc);
    }, SNAPSHOT_DEBOUNCE_MS),
  );
}

async function compact(docName: string, ydoc: YDoc): Promise<void> {
  try {
    const state = Y.encodeStateAsUpdate(ydoc);
    await db.transaction(async (tx) => {
      await tx
        .update(documents)
        .set({ snapshot: state, updatedAt: new Date() })
        .where(eq(documents.id, docName));
      await tx.delete(documentUpdates).where(eq(documentUpdates.documentId, docName));
    });
  } catch (err) {
    console.error(`[persistence] compact failed for ${docName}:`, err);
  }
}

/** Called by y-websocket when the last client disconnects. */
export async function writeState(docName: string, ydoc: YDoc): Promise<void> {
  const pending = snapshotTimers.get(docName);
  if (pending) {
    clearTimeout(pending);
    snapshotTimers.delete(docName);
  }
  await compact(docName, ydoc);
}
