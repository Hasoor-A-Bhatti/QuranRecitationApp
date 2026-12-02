import { BookOpen, Home, Library, Search } from 'lucide-react';
import type { NavTab } from './Sidebar';

interface MobileNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: Exclude<NavTab, 'album'>) => void;
}

export function MobileNav({ activeTab, onSelectTab }: MobileNavProps) {
  const items: { id: Exclude<NavTab, 'album'>; label: string; icon: typeof Home }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'browse', label: 'Chapters', icon: BookOpen },
    { id: 'search', label: 'Search', icon: Search },
    { id: 'library', label: 'Library', icon: Library },
  ];

  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed inset-x-0 bottom-0 z-30 glass-dock rounded-t-3xl border-b-0 border-x-0 pb-safe select-none"
    >
      <div className="grid grid-cols-4 h-[68px] px-1.5">
        {items.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectTab(id)}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors active:scale-95 ${
                active ? 'text-emerald-700' : 'text-slate-500 active:text-slate-900'
              }`}
            >
              <span
                className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors ${
                  active ? 'bg-emerald-600/12 text-emerald-700' : ''
                }`}
              >
                <Icon className="h-5.5 w-5.5" />
              </span>
              <span className="text-[11px] font-bold tracking-wide leading-none">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
