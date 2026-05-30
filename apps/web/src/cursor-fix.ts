import { Extension } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { yCursorPluginKey, ySyncPluginKey } from 'y-prosemirror';
import type { WebsocketProvider } from 'y-websocket';

type CursorState = { anchor: unknown; head: unknown };

/**
 * Workaround 1 — local rendering.
 *
 * y-prosemirror's cursor plugin only re-resolves remote cursor positions from
 * Yjs relative positions on remote syncs or awareness updates. For purely
 * local edits it maps existing decorations through the transaction mapping
 * with right-bias, which makes a remote user's caret drift forward visually
 * while you type past it. This appends a meta-only transaction after each
 * local doc change to force the createDecorations path, which re-resolves
 * from awareness and restores correct anchoring.
 *
 * See y-prosemirror cursor-plugin.js apply().
 */
export const CursorRefreshFix = Extension.create({
  name: 'cursorRefreshFix',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction(transactions, _oldState, newState) {
          if (transactions.some((tr) => tr.docChanged)) {
            return newState.tr.setMeta(yCursorPluginKey, { awarenessUpdated: true });
          }
          return null;
        },
      }),
    ];
  },
});

interface StableCursorOptions {
  provider: WebsocketProvider | null;
}

/**
 * Workaround 2 — broadcast side.
 *
 * When a tab applies a remote transaction, ProseMirror maps the local
 * selection through the transaction's mapping with right-bias, so the local
 * selection drifts forward. y-prosemirror's cursor plugin then encodes this
 * moved selection and broadcasts it as the new cursor — so every remote tab
 * sees this user's caret drift along with the typist's text.
 *
 * Fix: after each remote-origin transaction, revert our awareness cursor to
 * the snapshot we took before the remote change. We rely on plugin ordering:
 * this plugin is registered after CollaborationCursor, so its `update` runs
 * after y-prosemirror's, and y-websocket batches outgoing awareness updates
 * per tick — so only the final (reverted) value goes out.
 */
export const StableRemoteCursors = Extension.create<StableCursorOptions>({
  name: 'stableRemoteCursors',
  addOptions() {
    return { provider: null };
  },
  addProseMirrorPlugins() {
    const { provider } = this.options;
    if (!provider) return [];
    const awareness = provider.awareness;
    let lastGoodCursor: CursorState | null = null;

    return [
      new Plugin({
        view() {
          return {
            update(view) {
              const ystate = ySyncPluginKey.getState(view.state);
              if (ystate?.isChangeOrigin) {
                if (lastGoodCursor) {
                  awareness.setLocalStateField('cursor', lastGoodCursor);
                }
              } else {
                const current = awareness.getLocalState()?.cursor as CursorState | undefined;
                if (current) lastGoodCursor = current;
              }
            },
          };
        },
      }),
    ];
  },
});
