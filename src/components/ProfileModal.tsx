import { Capacitor } from '@capacitor/core';
import { ChevronRight, Download, LogOut, RefreshCw, RotateCcw, Trash2, User } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePlayer } from '../context/PlayerContext';
import type { SyncState, UserProfileValue } from '../hooks/useUserProfile';
import type { WebSessionValue } from '../hooks/useWebSession';
import type { AlbumSummary, SleepMode } from '../types/quran';
import { dayKey, formatPercent, TOTAL_CHAPTERS, TOTAL_VERSES } from '../utils/progress';
import { initialsOf } from './ProfileButton';
import { ProgressBar, ProgressRing, SleepRemaining } from './Progress';
import { SegmentedTabs } from './SegmentedTabs';
import { SignInCard } from './SignInCard';

interface ProfileModalProps {
  session: WebSessionValue;
  profile: UserProfileValue;
  albums: AlbumSummary[];
  onOpenAlbum: (slug: string) => void;
}

const PROVIDERS: Record<string, string> = { google: 'Google', microsoft: 'Microsoft', apple: 'Apple' };
const SYNC_LABELS: Record<SyncState, string> = {
  idle: 'Waiting to sync',
  syncing: 'Syncing…',
  synced: 'Synced to Cloud',
  local_only: 'On-device',
  error: 'Sync failed',
};
const SPEEDS = [0.75, 1, 1.25, 1.5].map((rate) => ({ value: String(rate), label: `${rate}×` }));
const SLEEP_OPTIONS: { value: SleepMode; label: string }[] = [
  { value: 'off', label: 'Off' },
  { value: 10, label: '10m' },
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
  { value: 'surah', label: 'End of Surah' },
];

const rowButton =
  'flex min-h-12 w-full items-center gap-3 px-4 text-left text-[17px] transition-colors active:bg-fill focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60';
const plainButton =
  'inline-flex h-11 items-center justify-center rounded-full px-5 text-[15px] font-semibold transition-transform active:scale-95 disabled:opacity-40';
const destructive = 'text-[#d70015] [[data-theme=dark]_&]:text-[#ff6961]';

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 px-4 text-[13px] font-semibold text-label-2">{title}</h3>
      <div className="hairline-list overflow-hidden rounded-xl bg-grouped">{children}</div>
    </section>
  );
}

function Setting({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-2 px-4 py-3">
      <div className="text-[15px] text-label">{label}</div>
      {children}
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (next: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className={rowButton}>
      <span className="min-w-0 flex-1 py-2.5 text-[15px] text-label">{label}</span>
      <span className={`flex h-[31px] w-[51px] shrink-0 rounded-full p-0.5 transition-colors ${checked ? 'bg-accent' : 'bg-fill-2'}`}>
        <span
          className={`h-[27px] w-[27px] rounded-full bg-white shadow-md transition-transform motion-reduce:transition-none ${checked ? 'translate-x-5' : ''}`}
        />
      </span>
    </button>
  );
}

export function ProfileModal(props: ProfileModalProps) {
  const { isProfileOpen } = usePlayer();
  // Mounted only while open, so confirmations and typed text never survive a close.
  return isProfileOpen ? <ProfileSheet {...props} /> : null;
}

function ProfileSheet({ session, profile, albums, onOpenAlbum }: ProfileModalProps) {
  const player = usePlayer();
  const { syncedProfile, updateSettings, chapterProgress, completedSet, sleepTimer } = player;
  const { settings } = syncedProfile;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [confirming, setConfirming] = useState<'reset' | 'delete' | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [toast, setToast] = useState('');
  const noteCount = Object.keys(player.verseNotes).length;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  const close = () => player.setProfileOpen(false);

  const started = albums
    .map((album) => ({ album, ...chapterProgress(album.number, album.verseCount) }))
    .filter((chapter) => chapter.completed > 0)
    // Unfinished first, furthest along first: the ones worth resuming.
    .sort((a, b) => Number(a.percent >= 100) - Number(b.percent >= 100) || b.percent - a.percent);

  const resume = (album: AlbumSummary) => {
    let ayah = 1;
    while (ayah <= album.verseCount && completedSet.has(`${album.number}:${ayah}`)) ayah += 1;
    close();
    onOpenAlbum(album.slug);
    void player.playAlbum(album.slug, ayah > album.verseCount ? 1 : ayah);
  };

  const exportProgress = async () => {
    const name = `minnatus-samee-progress-${dayKey()}.json`;
    const json = JSON.stringify({ exportedAt: new Date().toISOString(), ...syncedProfile }, null, 2);
    const file = new File([json], name, { type: 'application/json' });
    // WKWebView ignores <a download>; the share sheet is the way out on iPhone.
    if (Capacitor.isNativePlatform() && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] }).catch(() => {});
      return;
    }
    const url = URL.createObjectURL(file);
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const signOut = async () => {
    setBusy(true);
    await profile.syncNow();
    await session.signOut();
    setBusy(false); // only reached on iOS; the web has navigated away
  };

  const deleteAccount = async () => {
    setBusy(true);
    setDeleteError('');
    try {
      await profile.deleteAccount();
      setConfirming(null);
      setTyped('');
      setBusy(false);
      setToast('Your account and cloud data were deleted.');
      window.setTimeout(() => setToast(''), 5000);
    } catch {
      setDeleteError('Your account was not deleted. Check your connection and try again.');
      setBusy(false);
    }
  };

  const goal = settings.dailyGoalVerses;
  const today = player.todayCompletedCount;
  const syncState: SyncState = session.authenticated ? profile.syncState : 'local_only';
  const initials = initialsOf(session);

  return (
    <dialog
      ref={dialogRef}
      aria-label="Profile and settings"
      onClose={close}
      onClick={(e) => e.target === e.currentTarget && close()}
      className="sheet-surface m-0 h-[100dvh] max-h-none w-full max-w-none overflow-hidden p-0 backdrop:bg-black/55 motion-safe:animate-[sheet-up_380ms_cubic-bezier(0.32,0.72,0,1)] sm:m-auto sm:h-[min(88dvh,860px)] sm:w-[560px] sm:rounded-2xl sm:ring-1 sm:ring-separator"
    >
      <div className="h-full overflow-y-auto overscroll-contain">
        <header className="sticky top-0 z-10 grid grid-cols-[1fr_auto_1fr] items-center border-b-[0.5px] border-separator bg-app-bg/85 px-3 pt-safe backdrop-blur-xl">
          <span />
          <h2 className="py-3 text-[17px] font-semibold text-label">Profile</h2>
          <button type="button" autoFocus onClick={close} className="h-11 justify-self-end rounded-full px-2 text-[17px] font-semibold text-accent">
            Done
          </button>
        </header>

        <div className="space-y-6 px-4 py-4 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]">
          <section aria-label="Account" className="flex items-center gap-3 rounded-xl bg-grouped p-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-fill text-[19px] font-semibold text-accent">
              {initials || <User className="h-7 w-7" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[17px] font-semibold text-label">
                {session.authenticated ? (session.name ?? 'Signed in') : 'Guest'}
              </div>
              {session.email && <div className="truncate text-[13px] text-label-2">{session.email}</div>}
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px]">
                <span className="rounded-full bg-fill px-2 py-0.5 font-semibold text-label">
                  {session.authenticated ? (PROVIDERS[session.provider ?? ''] ?? 'Web account') : 'On This Device'}
                </span>
                <span role="status" className={syncState === 'error' ? destructive : 'text-label-2'}>
                  {SYNC_LABELS[syncState]}
                  {syncState === 'synced' && profile.lastSyncedAt
                    ? ` · ${new Date(profile.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                    : ''}
                </span>
              </div>
            </div>
            {session.authenticated && (
              <button
                type="button"
                onClick={() => void profile.syncNow()}
                disabled={syncState === 'syncing'}
                aria-label="Sync now"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-accent active:bg-fill disabled:opacity-40"
              >
                <RefreshCw className={`h-[18px] w-[18px] ${syncState === 'syncing' ? 'motion-safe:animate-spin' : ''}`} />
              </button>
            )}
          </section>

          {Capacitor.isNativePlatform() && !session.authenticated && <SignInCard session={session} />}

          <section aria-label="Quran completion" className="overflow-hidden rounded-xl bg-grouped">
            <div className="flex flex-col items-center pt-5 pb-4">
              <div className="relative">
                <ProgressRing percent={player.overallPercent} size={172} stroke={12} />
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-[34px] font-bold tabular-nums tracking-tight text-label">
                    {player.completedVerseCount && !player.overallPercent ? '<0.1%' : formatPercent(player.overallPercent)}
                  </span>
                  <span className="text-[13px] text-label-2">of the Quran</span>
                </div>
              </div>
              <p className="mt-3 text-[15px] tabular-nums text-label-2">
                {player.completedVerseCount.toLocaleString('en-US')} / {TOTAL_VERSES.toLocaleString('en-US')} verses
              </p>
            </div>
            <dl className="grid grid-cols-3 divide-x-[0.5px] divide-separator border-t-[0.5px] border-separator text-center">
              {[
                ['Chapters', `${player.completedChapterCount} / ${TOTAL_CHAPTERS}`],
                ['Streak', `${player.currentStreakDays} ${player.currentStreakDays === 1 ? 'day' : 'days'}`],
                ['Today', `${today} / ${goal}`],
              ].map(([term, value]) => (
                <div key={term} className="px-2 py-3">
                  <dt className="text-[12px] text-label-2">{term}</dt>
                  <dd className="text-[17px] font-semibold tabular-nums text-label">{value}</dd>
                  {term === 'Today' && <ProgressBar percent={(today / goal) * 100} className="mx-auto mt-1 w-14" />}
                </div>
              ))}
            </dl>
          </section>

          <Group title="Chapter Progress">
            {started.length === 0 && (
              <p className="px-4 py-3 text-[15px] text-label-2">Finish a verse and its chapter appears here.</p>
            )}
            {(showAll ? started : started.slice(0, 4)).map(({ album, percent }) => (
              <div key={album.slug} className="flex items-center gap-3 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between gap-2 text-[15px]">
                    <span className="truncate text-label">{album.name}</span>
                    <span className="shrink-0 tabular-nums text-label-2">{formatPercent(percent)}</span>
                  </div>
                  <ProgressBar percent={percent} className="mt-1.5" />
                </div>
                <button
                  type="button"
                  onClick={() => resume(album)}
                  aria-label={`${percent >= 100 ? 'Replay' : 'Resume'} ${album.name}`}
                  className={`${plainButton} !h-9 !px-3.5 bg-fill text-accent`}
                >
                  {percent >= 100 ? 'Replay' : 'Resume'}
                </button>
              </div>
            ))}
            {started.length > 4 && (
              <button type="button" onClick={() => setShowAll(!showAll)} className={`${rowButton} !text-[15px] text-accent`}>
                <span className="flex-1">{showAll ? 'Show fewer' : `Show all ${started.length}`}</span>
                <ChevronRight className={`h-4 w-4 ${showAll ? '-rotate-90' : 'rotate-90'}`} />
              </button>
            )}
          </Group>

          <Group title="Listening and Reading">
            <Setting label="Daily goal (verses)">
              <SegmentedTabs
                aria-label="Daily goal"
                value={String(goal)}
                onValueChange={(v) => updateSettings({ dailyGoalVerses: Number(v) })}
                options={['5', '10', '20', '30'].map((v) => ({ value: v, label: v }))}
              />
            </Setting>
            <Setting label="Default audio">
              <SegmentedTabs
                aria-label="Default audio mode"
                value={settings.defaultTranslationMode}
                onValueChange={(v) => updateSettings({ defaultTranslationMode: v })}
                options={[
                  { value: 'arabic', label: 'Arabic' },
                  { value: 'urdu', label: 'Urdu' },
                  { value: 'urdu_footnotes', label: '+ Footnotes' },
                ]}
              />
            </Setting>
            <Setting label="Arabic speed">
              <SegmentedTabs
                aria-label="Arabic speed"
                value={String(settings.arabicPlaybackRate)}
                onValueChange={(v) => updateSettings({ arabicPlaybackRate: Number(v) })}
                options={SPEEDS}
              />
            </Setting>
            <Setting label="Urdu and footnotes speed">
              <SegmentedTabs
                aria-label="Urdu and footnotes speed"
                value={String(settings.urduPlaybackRate)}
                onValueChange={(v) => updateSettings({ urduPlaybackRate: Number(v) })}
                options={SPEEDS}
              />
            </Setting>
            <Setting label="Sleep timer">
              <div role="group" aria-label="Sleep timer" className="grid grid-cols-[repeat(4,1fr)_2.2fr] gap-1.5">
                {SLEEP_OPTIONS.map(({ value, label }) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={sleepTimer.mode === value}
                    onClick={() => player.setSleepTimer(value)}
                    className={`h-10 whitespace-nowrap rounded-full text-[13px] font-semibold ${
                      sleepTimer.mode === value ? 'bg-accent text-white' : 'bg-fill text-label'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <SleepRemaining />
            </Setting>
            <Setting label="Script text size">
              <SegmentedTabs
                aria-label="Script text size"
                value={settings.textSize}
                onValueChange={(v) => updateSettings({ textSize: v })}
                options={[
                  { value: 'compact', label: 'Compact' },
                  { value: 'standard', label: 'Standard' },
                  { value: 'large', label: 'Large' },
                ]}
              />
            </Setting>
            <Toggle
              label="Auto-mark verses completed"
              checked={settings.autoMarkCompleted}
              onChange={(autoMarkCompleted) => updateSettings({ autoMarkCompleted })}
            />
            <Toggle
              label="Smart resume across devices"
              checked={settings.smartResume}
              onChange={(smartResume) => updateSettings({ smartResume })}
            />
            <Toggle
              label="Dark appearance"
              checked={settings.theme === 'dark'}
              onChange={(dark) => updateSettings({ theme: dark ? 'dark' : 'light' })}
            />
          </Group>

          <Group title="Account and Data">
            <div className="flex min-h-12 items-center justify-between px-4 text-[17px] text-label">
              Study notes <span className="tabular-nums text-label-2">{noteCount}</span>
            </div>
            <button type="button" onClick={() => void exportProgress()} className={`${rowButton} text-accent`}>
              <Download className="h-5 w-5" /> Export Progress (JSON)
            </button>
            <button type="button" onClick={() => setConfirming('reset')} className={`${rowButton} text-accent`}>
              <RotateCcw className="h-5 w-5" /> Reset Reading Progress
            </button>
            {confirming === 'reset' && (
              <div role="group" aria-label="Confirm reset" className="space-y-3 px-4 py-3">
                <p className="text-[15px] text-label">
                  Clear every completed verse and your streak? Bookmarks and settings stay.
                </p>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setConfirming(null)} className={`${plainButton} bg-fill text-label`}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      profile.resetProgress();
                      setConfirming(null);
                    }}
                    className={`${plainButton} bg-[#d70015] text-white`}
                  >
                    Reset Progress
                  </button>
                </div>
              </div>
            )}
            {session.authenticated && (
              <>
                <button type="button" onClick={() => void signOut()} disabled={busy} className={`${rowButton} text-accent`}>
                  <LogOut className="h-5 w-5" /> Sign Out
                </button>
                <button type="button" onClick={() => setConfirming('delete')} className={`${rowButton} ${destructive}`}>
                  <Trash2 className="h-5 w-5" /> Delete Account &amp; Cloud Data
                </button>
              </>
            )}
            {session.authenticated && confirming === 'delete' && (
              <form
                className="space-y-3 px-4 py-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (typed === 'DELETE' && !busy) void deleteAccount();
                }}
              >
                <label className="block text-[15px] text-label">
                  This permanently removes your account data from the cloud and this device. Type DELETE to confirm.
                  <input
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    className="mt-2 h-11 w-full rounded-[10px] bg-fill px-3 text-base text-label outline-none focus:ring-2 focus:ring-accent/50"
                  />
                </label>
                {deleteError && (
                  <p role="alert" className={`text-[13px] ${destructive}`}>
                    {deleteError}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirming(null);
                      setTyped('');
                    }}
                    className={`${plainButton} bg-fill text-label`}
                  >
                    Cancel
                  </button>
                  <button type="submit" disabled={typed !== 'DELETE' || busy} className={`${plainButton} bg-[#d70015] text-white`}>
                    Delete Account
                  </button>
                </div>
              </form>
            )}
          </Group>
        </div>
      </div>
      {/* Inside the dialog, or the top layer would paint over it. */}
      <p
        role="status"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] mx-auto max-w-sm rounded-2xl bg-grouped-2 px-4 py-3 text-center text-[15px] font-semibold text-label shadow-lg empty:hidden"
      >
        {toast}
      </p>
    </dialog>
  );
}
