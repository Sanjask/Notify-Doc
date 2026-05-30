import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { apiUrl } from '../config';

interface DocSummary {
  id: string;
  title: string;
  updatedAt: string;
  role: 'owner' | 'editor';
}

function DocList({ docs }: { docs: DocSummary[] }) {
  if (docs.length === 0) {
    return <p className="notify-empty">No documents here yet.</p>;
  }
  return (
    <ul className="notify-doc-list">
      {docs.map((doc) => (
        <li key={doc.id}>
          <Link to={`/doc/${doc.id}`}>
            <strong>{doc.title}</strong>
            <span className="notify-doc-meta">{new Date(doc.updatedAt).toLocaleString()}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function DashboardPage() {
  const { user, signOut } = useAuth();
  const [docs, setDocs] = useState<DocSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    let cancelled = false;
    fetch(apiUrl('/api/documents'), { credentials: 'include' })
      .then((res) => (res.ok ? (res.json() as Promise<DocSummary[]>) : []))
      .then((rows) => {
        if (!cancelled) setDocs(rows);
      })
      .catch(() => {
        if (!cancelled) setDocs([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!user) return null;

  const createDoc = async () => {
    setCreating(true);
    try {
      const res = await fetch(apiUrl('/api/documents'), {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Failed to create');
      const doc = (await res.json()) as DocSummary;
      navigate(`/doc/${doc.id}`);
    } catch (err) {
      console.error(err);
      setCreating(false);
    }
  };

  const owned = docs.filter((d) => d.role === 'owner');
  const shared = docs.filter((d) => d.role === 'editor');

  return (
    <div className="notify-page">
      <header className="notify-header">
        <h1>Notify</h1>
        <div className="notify-user-info">
          {user.avatarUrl && (
            <img
              src={user.avatarUrl}
              alt=""
              className="notify-avatar"
              referrerPolicy="no-referrer"
            />
          )}
          <span>{user.name ?? user.email}</span>
          <button type="button" className="link-btn" onClick={() => void signOut()}>
            Sign out
          </button>
        </div>
      </header>

      <section>
        <div className="notify-doc-list-header">
          <h2>Your documents</h2>
          <button
            type="button"
            className="primary-btn"
            onClick={() => void createDoc()}
            disabled={creating}
          >
            {creating ? 'Creating…' : '+ New document'}
          </button>
        </div>
        {loading ? <p className="notify-empty">Loading…</p> : <DocList docs={owned} />}
      </section>

      <section style={{ marginTop: 32 }}>
        <div className="notify-doc-list-header">
          <h2>Shared with you</h2>
        </div>
        {loading ? null : <DocList docs={shared} />}
      </section>
    </div>
  );
}
