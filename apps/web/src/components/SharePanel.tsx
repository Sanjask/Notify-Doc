import { useEffect, useState } from 'react';
import { apiUrl } from '../config';

interface SharePanelProps {
  docId: string;
  initialShareUrl: string | null;
  onChange: (next: string | null) => void;
}

export function SharePanel({ docId, initialShareUrl, onChange }: SharePanelProps) {
  const [open, setOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState(initialShareUrl);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => setShareUrl(initialShareUrl), [initialShareUrl]);

  const enable = async () => {
    setBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/documents/${docId}/share`), {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('share failed');
      const { shareUrl: url } = (await res.json()) as { shareUrl: string };
      setShareUrl(url);
      onChange(url);
    } catch (err) {
      console.error(err);
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!window.confirm('Stop sharing? Everyone you shared with will lose access.')) return;
    setBusy(true);
    try {
      const res = await fetch(apiUrl(`/api/documents/${docId}/share`), {
        method: 'DELETE',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('revoke failed');
      setShareUrl(null);
      onChange(null);
    } catch (err) {
      console.error(err);
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="share-wrapper">
      <button type="button" className="primary-btn" onClick={() => setOpen((o) => !o)}>
        Share
      </button>
      {open && (
        <div className="share-panel">
          {shareUrl ? (
            <>
              <div className="share-row">
                <input readOnly value={shareUrl} className="share-input" />
                <button type="button" className="link-btn" onClick={() => void copy()}>
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <p className="share-help">Anyone signed in with this link can edit this document.</p>
              <button
                type="button"
                className="link-btn share-revoke"
                onClick={() => void disable()}
                disabled={busy}
              >
                Stop sharing
              </button>
            </>
          ) : (
            <>
              <p className="share-help">This document is private. Generate a link to share it.</p>
              <button
                type="button"
                className="primary-btn"
                onClick={() => void enable()}
                disabled={busy}
              >
                {busy ? 'Generating…' : 'Create share link'}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
