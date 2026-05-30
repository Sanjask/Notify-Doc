import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import { CursorRefreshFix, StableRemoteCursors } from '../cursor-fix';
import { useAuth } from '../auth/AuthContext';
import { SharePanel } from '../components/SharePanel';
import { apiUrl, WS_URL } from '../config';

const CURSOR_COLORS = [
  '#ef4444',
  '#f97316',
  '#eab308',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
];

function pickRandom<T>(arr: readonly T[]): T {
  const item = arr[Math.floor(Math.random() * arr.length)];
  if (item === undefined) throw new Error('pickRandom called with empty array');
  return item;
}

type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';
type CursorUser = { name: string; color: string };
type Collab = { ydoc: Y.Doc; provider: WebsocketProvider };
type DocRole = 'owner' | 'editor';

interface DocMeta {
  id: string;
  title: string;
  updatedAt: string;
  role: DocRole;
  shareUrl: string | null;
}

function CollabEditor({ collab, user }: { collab: Collab; user: CursorUser }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ history: false }),
      Collaboration.configure({ document: collab.ydoc }),
      CollaborationCursor.configure({ provider: collab.provider, user }),
      CursorRefreshFix,
      StableRemoteCursors.configure({ provider: collab.provider }),
    ],
    editorProps: { attributes: { class: 'notify-editor' } },
  });
  return <EditorContent editor={editor} />;
}

function statusColor(status: ConnectionStatus): string {
  if (status === 'connected') return '#16a34a';
  if (status === 'connecting') return '#d97706';
  return '#dc2626';
}

export function DocPage() {
  const { docId = '' } = useParams<{ docId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user: authUser, signOut } = useAuth();
  const navigate = useNavigate();

  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [collab, setCollab] = useState<Collab | null>(null);
  const [meta, setMeta] = useState<DocMeta | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [joining, setJoining] = useState(false);
  const titleSaveTimer = useRef<number | null>(null);

  const shareToken = searchParams.get('share');

  const cursorUser = useMemo<CursorUser>(
    () => ({
      name: authUser?.name ?? authUser?.email ?? 'Anonymous',
      color: pickRandom(CURSOR_COLORS),
    }),
    [authUser?.name, authUser?.email],
  );

  // If we arrived via a share link, claim access first, then strip the param
  // so a refresh doesn't try to re-join.
  useEffect(() => {
    if (!shareToken) return;
    setJoining(true);
    fetch(apiUrl(`/api/documents/${docId}/join`), {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: shareToken }),
    })
      .catch(() => undefined)
      .finally(() => {
        setSearchParams({}, { replace: true });
        setJoining(false);
      });
  }, [docId, shareToken, setSearchParams]);

  const loadMeta = useCallback(() => {
    let cancelled = false;
    fetch(apiUrl(`/api/documents/${docId}`), { credentials: 'include' })
      .then(async (res) => {
        if (res.status === 404) {
          if (!cancelled) setNotFound(true);
          return null;
        }
        return res.ok ? ((await res.json()) as DocMeta) : null;
      })
      .then((m) => {
        if (!cancelled && m) {
          setMeta(m);
          setNotFound(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [docId]);

  useEffect(() => {
    if (joining) return;
    return loadMeta();
  }, [loadMeta, joining]);

  useEffect(() => {
    if (notFound || joining) return;
    const ydoc = new Y.Doc();
    const provider = new WebsocketProvider(WS_URL, docId, ydoc);
    const onStatus = (event: { status: ConnectionStatus }) => setStatus(event.status);
    provider.on('status', onStatus);
    setCollab({ ydoc, provider });

    return () => {
      provider.off('status', onStatus);
      provider.destroy();
      ydoc.destroy();
      setCollab(null);
      setStatus('connecting');
    };
  }, [docId, notFound, joining]);

  const onTitleChange = (next: string) => {
    setMeta((prev) => (prev ? { ...prev, title: next } : prev));
    if (titleSaveTimer.current) window.clearTimeout(titleSaveTimer.current);
    titleSaveTimer.current = window.setTimeout(() => {
      void fetch(apiUrl(`/api/documents/${docId}`), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: next }),
      });
    }, 500);
  };

  if (notFound) {
    return (
      <div className="notify-page">
        <h1>Document not found</h1>
        <p>
          You don&apos;t have access to this document, or it doesn&apos;t exist.{' '}
          <button type="button" className="link-btn" onClick={() => navigate('/dashboard')}>
            Back to dashboard
          </button>
        </p>
      </div>
    );
  }

  return (
    <div className="notify-page">
      <header className="notify-header">
        <Link to="/dashboard" className="notify-back">
          ← Dashboard
        </Link>
        <div className="notify-user-info">
          {meta?.role === 'owner' && (
            <SharePanel
              docId={docId}
              initialShareUrl={meta.shareUrl}
              onChange={(url) => setMeta((prev) => (prev ? { ...prev, shareUrl: url } : prev))}
            />
          )}
          {authUser?.avatarUrl && (
            <img
              src={authUser.avatarUrl}
              alt=""
              className="notify-avatar"
              referrerPolicy="no-referrer"
            />
          )}
          <span>{authUser?.name ?? authUser?.email}</span>
          <button type="button" className="link-btn" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </header>

      <input
        className="notify-title-input"
        value={meta?.title ?? ''}
        placeholder="Untitled"
        onChange={(e) => onTitleChange(e.target.value)}
      />

      <p className="notify-status">
        WebSocket: <span style={{ color: statusColor(status), fontWeight: 600 }}>{status}</span>
        {meta?.role === 'editor' && <span className="role-pill">shared with you</span>}
        <span className="notify-user" style={{ background: cursorUser.color }}>
          {cursorUser.name}
        </span>
      </p>

      {collab ? (
        <CollabEditor collab={collab} user={cursorUser} />
      ) : (
        <div className="notify-editor">Connecting…</div>
      )}
    </div>
  );
}
