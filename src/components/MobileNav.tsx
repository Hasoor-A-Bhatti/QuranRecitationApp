import { BookOpen, Home, Library, Search } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { memo } from 'react';
import type { NavTab } from './Sidebar';

interface MobileNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: Exclude<NavTab, 'album'>) => void;
}

type DockTab = Exclude<NavTab, 'album'>;

const PRIMARY_ITEMS: { id: Exclude<NavTab, 'album' | 'search'>; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'browse', label: 'Chapters', icon: BookOpen },
  { id: 'library', label: 'Library', icon: Library },
];

const PRIMARY_INDEX: Record<(typeof PRIMARY_ITEMS)[number]['id'], number> = {
  home: 0,
  browse: 1,
  library: 2,
};

export const MOBILE_DOCK_BOTTOM = 'max(0.75rem, calc(env(safe-area-inset-bottom, 0px) - 0.25rem))';

/**
 * Mobile dock: keep the Apple-glass look, but use a light transform-only indicator instead of
 * the heavier canvas/WebGL lens. This avoids scroll jank and delayed route changes on phones.
 */
export const MobileNav = memo(function MobileNav({ activeTab, onSelectTab }: MobileNavProps) {
  const routed = activeTab === 'album' ? null : activeTab;
  const current = routed;
  const reduceMotion = useReducedMotion();
  const pillTransition = reduceMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 520, damping: 42, mass: 0.72 };

  const select = (id: DockTab) => {
    if (id === current) return;
    onSelectTab(id);
  };

  const capsuleTab = current && current !== 'search' ? current : null;
  const searchActive = current === 'search';

  return (
    <nav
      aria-label="Tab bar"
      className="lg:hidden fixed inset-x-4 z-30 mx-auto flex max-w-[440px] select-none items-center gap-2.5"
      style={{ bottom: MOBILE_DOCK_BOTTOM }}
    >
      <div
        role="radiogroup"
        aria-label="App sections"
        className="glass-nav-shell relative grid h-[62px] flex-1 grid-cols-3 overflow-hidden rounded-full p-1"
      >
        {capsuleTab && (
          <motion.span
            aria-hidden
            className="glass-nav-indicator pointer-events-none absolute inset-y-1 left-1 rounded-full"
            style={{ width: 'calc((100% - 0.5rem) / 3)' }}
            animate={{ x: `${PRIMARY_INDEX[capsuleTab] * 100}%` }}
            transition={pillTransition}
          />
        )}

        {PRIMARY_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = current === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => select(id)}
              className="glass-nav-button relative z-10 flex flex-col items-center justify-center gap-[3px] rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent/50 active:scale-[0.98]"
            >
              <span
                className={`relative z-20 flex flex-col items-center gap-[3px] transition-colors duration-150 ${
                  active ? 'text-accent' : 'text-label-2'
                }`}
              >
                <Icon className="h-[22px] w-[22px]" strokeWidth={active ? 2.25 : 1.95} />
                <span className="text-[10px] font-semibold leading-none tracking-[0.01em]">{label}</span>
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        aria-label="Search"
        aria-current={searchActive ? 'page' : undefined}
        onClick={() => select('search')}
        className={`glass-nav-action relative flex h-[62px] w-[62px] shrink-0 items-center justify-center overflow-hidden rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent/50 active:scale-[0.98] ${
          searchActive ? 'text-accent' : 'text-label-2'
        }`}
      >
        {searchActive && (
          <span
            aria-hidden
            className="glass-nav-indicator pointer-events-none absolute inset-1 rounded-full"
          />
        )}
        <Search className="relative z-10 h-[24px] w-[24px]" strokeWidth={searchActive ? 2.35 : 2.05} />
      </button>
    </nav>
  );
});
