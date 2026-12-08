// ============================================================================
// ASK JUNO — brand mark
// ============================================================================
// The meridian globe badge from the Ask Juno reference design: an indigo
// radial-gradient disc carrying a thin white globe. Used anywhere the old
// letter "J" square appeared so the product reads consistently.
// ============================================================================

export function JunoMark({
  size = 32,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`inline-grid shrink-0 place-items-center rounded-full text-white shadow-[0_1px_2px_rgba(48,71,240,0.35),inset_0_1px_0_rgba(255,255,255,0.25)] ${className}`}
      style={{
        width: size,
        height: size,
        background:
          'radial-gradient(120% 120% at 30% 20%, #4F62FF 0%, #3047F0 55%, #1E2FB8 100%)',
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width={size * 0.58}
        height={size * 0.58}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
      >
        <circle cx="12" cy="12" r="9.2" />
        <ellipse cx="12" cy="12" rx="4.2" ry="9.2" />
        <path d="M12 2.8v18.4" />
      </svg>
    </span>
  );
}
