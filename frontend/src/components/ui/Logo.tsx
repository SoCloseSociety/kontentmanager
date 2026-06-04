/** The KontentManager mark: a sonar sweep over concentric rings, violet to cyan. Pure SVG so it is
 *  crisp at any size and needs no asset. Mirrors the .app icon. */
export function LogoMark({ size = 28 }: { size?: number }) {
  const id = "km-logo-grad";
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <defs>
        <linearGradient id={id} x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop stopColor="#8B5CF6" />
          <stop offset="1" stopColor="#06B6D4" />
        </linearGradient>
      </defs>
      <circle cx="16" cy="16" r="11" stroke={`url(#${id})`} strokeWidth="1.5" opacity="0.45" />
      <circle cx="16" cy="16" r="7.5" stroke={`url(#${id})`} strokeWidth="1.5" opacity="0.7" />
      <circle cx="16" cy="16" r="4" stroke={`url(#${id})`} strokeWidth="1.8" />
      <line x1="16" y1="16" x2="24" y2="8" stroke="#8B5CF6" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="16" cy="16" r="2" fill="#06B6D4" />
    </svg>
  );
}

export function Logo() {
  return (
    <div className="flex items-center gap-2">
      <LogoMark size={26} />
      <span className="font-display text-sm font-semibold tracking-tight">
        Kontent<span className="text-cyan-glow">Manager</span>
      </span>
    </div>
  );
}
