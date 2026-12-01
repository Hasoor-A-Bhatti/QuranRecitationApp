export function EqualizerBars({
  playing = true,
  className = 'h-3.5 w-3.5',
}: {
  playing?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-end justify-between gap-[2px] ${className}`}
      aria-hidden="true"
    >
      <span
        className={`w-[3px] rounded-full bg-emerald-600 transition-all ${
          playing ? 'eq-bar-1' : 'h-[35%]'
        }`}
      />
      <span
        className={`w-[3px] rounded-full bg-emerald-600 transition-all ${
          playing ? 'eq-bar-2' : 'h-[65%]'
        }`}
      />
      <span
        className={`w-[3px] rounded-full bg-emerald-600 transition-all ${
          playing ? 'eq-bar-3' : 'h-[45%]'
        }`}
      />
    </span>
  );
}
