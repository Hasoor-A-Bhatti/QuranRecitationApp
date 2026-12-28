import { ArrowDown, ArrowDownToLine, Check, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { DownloadStatus } from '../context/DownloadsContext';

interface DownloadButtonProps {
  status: DownloadStatus;
  label: string;
  onDownload: () => void;
  onCancel: () => void;
  onRemove: () => void;
  className?: string;
  size?: 'md' | 'lg';
}

/**
 * Apple Music-style download control.
 * none/partial → arrow; downloading → progress ring with stop square; downloaded → filled check.
 * Removing takes two taps (the second within 3s) so it can't happen by accident.
 */
export function DownloadButton({
  status,
  label,
  onDownload,
  onCancel,
  onRemove,
  className = '',
  size = 'md',
}: DownloadButtonProps) {
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (!confirmRemove) return;
    const t = window.setTimeout(() => setConfirmRemove(false), 3000);
    return () => window.clearTimeout(t);
  }, [confirmRemove]);

  useEffect(() => {
    if (status.state !== 'downloaded') setConfirmRemove(false);
  }, [status.state]);

  const dim = 'h-11 w-11';
  const icon = size === 'lg' ? 'h-5 w-5' : 'h-4.5 w-4.5';

  const handleClick = () => {
    if (status.state === 'downloading') {
      onCancel();
    } else if (status.state === 'downloaded') {
      if (confirmRemove) {
        setConfirmRemove(false);
        onRemove();
      } else {
        setConfirmRemove(true);
      }
    } else {
      onDownload();
    }
  };

  let aria = `Download ${label}`;
  if (status.state === 'downloading') aria = `Stop downloading ${label}`;
  else if (status.state === 'downloaded') aria = confirmRemove ? `Confirm remove download of ${label}` : `Remove download of ${label}`;
  else if (status.state === 'partial') aria = `Finish downloading ${label}`;

  if (confirmRemove) {
    return (
      <button
        type="button"
        onClick={handleClick}
        aria-label={aria}
        className={`inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-[#ff453a]/15 px-3.5 text-xs font-semibold text-[#ff453a] transition active:scale-95 ${className}`}
      >
        <Trash2 className="h-4 w-4" />
        Remove Download
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={aria}
      title={aria}
      className={`relative flex ${dim} shrink-0 items-center justify-center rounded-full transition active:scale-95 ${className}`}
    >
      {status.state === 'downloading' ? (
        <ProgressRing progress={status.progress} />
      ) : status.state === 'downloaded' ? (
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-accent text-white">
          <Check className="h-4 w-4" strokeWidth={3} />
        </span>
      ) : status.state === 'partial' ? (
        <ArrowDownToLine className={`${icon} text-accent`} />
      ) : (
        <ArrowDown className={`${icon} text-accent`} strokeWidth={2.5} />
      )}
    </button>
  );
}

function ProgressRing({ progress }: { progress: number }) {
  const r = 12;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0.03, Math.min(1, progress));
  return (
    <span className="relative flex h-7 w-7 items-center justify-center">
      <svg viewBox="0 0 28 28" className="absolute inset-0 h-7 w-7 -rotate-90">
        <circle cx="14" cy="14" r={r} fill="none" stroke="currentColor" strokeWidth="2.5" className="text-label/15" />
        <circle
          cx="14"
          cy="14"
          r={r}
          fill="none"
          stroke="var(--app-accent)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped)}
          style={{ transition: 'stroke-dashoffset 300ms ease' }}
        />
      </svg>
      <span className="h-2 w-2 rounded-[2px] bg-accent" />
    </span>
  );
}

/** Small "downloaded" glyph for list rows, like Apple Music's arrow.down.circle.fill. */
export function DownloadedBadge({ className = '' }: { className?: string }) {
  return (
    <span
      aria-label="Downloaded"
      title="Downloaded"
      className={`inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-label-3 text-white ${className}`}
    >
      <ArrowDown className="h-2.5 w-2.5" strokeWidth={3.5} />
    </span>
  );
}
