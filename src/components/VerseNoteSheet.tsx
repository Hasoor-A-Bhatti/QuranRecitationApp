import { Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '../context/PlayerContext';
import type { NoteTag } from '../types/quran';
import { MAX_NOTE_LENGTH, MAX_NOTES, NOTE_TAGS } from '../utils/progress';

export function VerseNoteSheet() {
  const { noteVerseKey } = usePlayer();
  // Keyed by verse, so a draft never leaks from one verse to the next.
  return noteVerseKey ? <NoteSheet key={noteVerseKey} verseKey={noteVerseKey} /> : null;
}

function NoteSheet({ verseKey }: { verseKey: string }) {
  const { verseNotes, saveVerseNote, deleteVerseNote, openVerseNote } = usePlayer();
  const existing = verseNotes[verseKey];
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState(existing?.text ?? '');
  const [tag, setTag] = useState<NoteTag>(existing?.tag ?? 'reflection');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const dirty = text !== (existing?.text ?? '') || (Boolean(existing) && tag !== existing?.tag);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const close = () => openVerseNote(null);
  const save = () => {
    if (saveVerseNote(verseKey, text, tag)) close();
    else setError(`You have ${MAX_NOTES} notes, the most an account can hold. Delete one to add another.`);
  };

  return (
    <dialog
      ref={dialogRef}
      aria-label={`Study note for verse ${verseKey}`}
      onClose={close}
      // Escape or a stray tap outside must not throw away typing; Cancel does that on purpose.
      onCancel={(e) => dirty && e.preventDefault()}
      onClick={(e) => e.target === e.currentTarget && !dirty && close()}
      className="sheet-surface m-0 h-[100dvh] max-h-none w-full max-w-none overflow-hidden p-0 backdrop:bg-black/55 motion-safe:animate-[sheet-up_380ms_cubic-bezier(0.32,0.72,0,1)] sm:m-auto sm:h-fit sm:max-h-[88dvh] sm:w-[520px] sm:rounded-2xl sm:ring-1 sm:ring-separator"
    >
      <div className="max-h-full overflow-y-auto overscroll-contain">
        {/* Actions sit at the top so the keyboard never covers them. */}
        <header className="sticky top-0 z-10 grid grid-cols-[1fr_auto_1fr] items-center border-b-[0.5px] border-separator bg-app-bg/85 px-3 pt-safe backdrop-blur-xl">
          <button type="button" onClick={close} className="h-11 justify-self-start rounded-full px-2 text-[17px] text-accent">
            Cancel
          </button>
          <h2 className="py-3 text-[17px] font-semibold text-label">Verse {verseKey}</h2>
          <button
            type="button"
            onClick={save}
            disabled={!text.trim() || (Boolean(existing) && !dirty)}
            className="h-11 justify-self-end rounded-full px-2 text-[17px] font-semibold text-accent disabled:opacity-40"
          >
            Save
          </button>
        </header>

        <div className="space-y-4 px-4 py-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
          <div role="group" aria-label="Category" className="flex flex-wrap gap-2">
            {NOTE_TAGS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={tag === value}
                onClick={() => setTag(value)}
                className={`h-10 rounded-full px-4 text-[15px] font-semibold ${
                  tag === value ? 'bg-accent text-white' : 'bg-grouped text-label'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div>
            <textarea
              autoFocus
              aria-label="Study note"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX_NOTE_LENGTH}
              rows={8}
              dir="auto"
              placeholder="What do you want to remember about this verse?"
              className="block w-full resize-y rounded-xl bg-grouped p-4 text-[17px] leading-relaxed text-label outline-none placeholder:text-label-2 focus:ring-2 focus:ring-accent/50"
            />
            <p className="mt-1.5 px-1 text-right text-[12px] tabular-nums text-label-2">
              {text.length.toLocaleString('en-US')} / {MAX_NOTE_LENGTH.toLocaleString('en-US')}
            </p>
          </div>

          {error && (
            <p role="alert" className="text-[13px] text-[#d70015] [[data-theme=dark]_&]:text-[#ff6961]">
              {error}
            </p>
          )}

          {existing && (
            <button
              type="button"
              onClick={() => {
                if (!confirmDelete) return setConfirmDelete(true);
                deleteVerseNote(verseKey);
                close();
              }}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-grouped text-[17px] text-[#d70015] [[data-theme=dark]_&]:text-[#ff6961]"
            >
              <Trash2 className="h-5 w-5" /> {confirmDelete ? 'Tap again to delete' : 'Delete Note'}
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
