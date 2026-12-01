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
      className="lg:hidden fixed inset-x-0 bottom-0 z-30 border-t border-white/[0.08] bg-[#0b0d11]/95 backdrop-blur-xl pb-safe"
    >
      <div className="grid grid-cols-4 h-16">
        {items.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectTab(id)}
              className={`flex flex-col items-center justify-center gap-1 transition-colors ${
                active ? 'text-emerald-400' : 'text-zinc-400 active:text-zinc-200'
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="text-[10px] font-semibold tracking-wide">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
