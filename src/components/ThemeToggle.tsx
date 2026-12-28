import { Moon, Sun } from 'lucide-react';
import { memo } from 'react';
import { useTheme } from '../context/ThemeContext';

interface ThemeToggleProps {
  compact?: boolean;
  className?: string;
}

export const ThemeToggle = memo(function ThemeToggle({ compact = false, className = '' }: ThemeToggleProps) {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode';

  if (compact) {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={label}
        title={label}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-fill text-accent transition-[background-color,color,transform] duration-150 hover:bg-fill-2 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${className}`}
      >
        {isDark ? <Sun className="h-[18px] w-[18px]" strokeWidth={2.2} /> : <Moon className="h-[18px] w-[18px]" strokeWidth={2.2} />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-fill px-3 text-[13px] font-semibold text-accent transition-[background-color,color,transform] duration-150 hover:bg-fill-2 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 ${className}`}
    >
      {isDark ? <Sun className="h-4 w-4 shrink-0" strokeWidth={2.2} /> : <Moon className="h-4 w-4 shrink-0" strokeWidth={2.2} />}
      <span>{isDark ? 'Light' : 'Dark'}</span>
    </button>
  );
});
