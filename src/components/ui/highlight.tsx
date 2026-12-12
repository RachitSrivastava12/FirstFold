import type { CSSProperties, ReactNode } from "react";

type HighlightProps = {
  children: ReactNode;
  /** Optional small illustration shown inside the marker, before the word. */
  icon?: ReactNode;
  /** Delay before the marker sweeps in, so several highlights can stagger. */
  delayMs?: number;
};

export function Highlight({ children, icon, delayMs }: HighlightProps) {
  const style =
    delayMs === undefined ? undefined : ({ "--highlight-delay": `${delayMs}ms` } as CSSProperties);

  return (
    <span className="highlight" style={style}>
      {icon}
      {children}
    </span>
  );
}
