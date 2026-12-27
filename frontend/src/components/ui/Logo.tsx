/** The KontentManager mark: a sonar sweep over concentric rings. Pure SVG, mirrors the .app icon. */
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
      <circle cx="16" cy="16" r="13" stroke={`url(#${id})`} strokeWidth="1.8" opacity="0.5" />
      <circle cx="16" cy="16" r="8.5" stroke={`url(#${id})`} strokeWidth="1.8" opacity="0.8" />
      <line x1="16" y1="16" x2="25" y2="7" stroke="#8B5CF6" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="16" cy="16" r="3" fill="#06B6D4" />
    </svg>
  );
}
