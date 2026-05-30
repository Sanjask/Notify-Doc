declare module 'y-websocket/bin/utils' {
  import type { IncomingMessage } from 'node:http';
  import type { WebSocket } from 'ws';
  import type * as Y from 'yjs';

  export function setupWSConnection(
    ws: WebSocket,
    req: IncomingMessage,
    options?: { docName?: string; gc?: boolean },
  ): void;

  export interface Persistence {
    bindState: (docName: string, ydoc: Y.Doc) => void | Promise<void>;
    writeState: (docName: string, ydoc: Y.Doc) => Promise<unknown>;
    provider?: unknown;
  }

  export function setPersistence(persistence: Persistence | null): void;
  export function getPersistence(): Persistence | null;
}
