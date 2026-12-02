import type { ToolIcon as ToolIconId } from "@/lib/camofduty/tools/catalog";

const PATHS: Record<ToolIconId, React.ReactNode> = {
  dof: (
    <>
      <path d="M3 18h18" />
      <path d="M5 18V9M12 18V5M19 18V9" />
      <rect x="9.5" y="3" width="5" height="16" rx="1" strokeDasharray="2 2" />
    </>
  ),
  exposure: (
    <>
      <path d="M12 3l9 16H3z" />
      <circle cx="12" cy="13" r="2.5" />
    </>
  ),
  angle: (
    <>
      <path d="M3 12l18-8M3 12l18 8" />
      <path d="M9 9.4a7 7 0 0 1 0 5.2" />
    </>
  ),
  motion: (
    <>
      <circle cx="16" cy="12" r="4" />
      <path d="M2 9h7M4 12h6M2 15h7" />
    </>
  ),
  light: (
    <>
      <circle cx="5" cy="12" r="2.5" />
      <path d="M9 8l11-4M9 16l11 4M10 12h10" />
    </>
  ),
  kelvin: (
    <>
      <path d="M12 3a2 2 0 0 1 2 2v9a4 4 0 1 1-4 0V5a2 2 0 0 1 2-2z" />
      <path d="M12 9v7" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1" />
      <path d="M9 5v14M15 5v14M3 9.7h18M3 14.3h18" />
    </>
  ),
};

export default function ToolIcon({ icon, size = 22 }: { icon: ToolIconId; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[icon]}
    </svg>
  );
}
