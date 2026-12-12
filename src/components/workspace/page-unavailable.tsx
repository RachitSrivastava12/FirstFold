import Link from "next/link";
import { buttonStyles } from "@/components/ui/button-styles";

/** Rendered by a page if the analysis can't be read; normally the layout shows its own message first. */
export function WorkspacePageUnavailable() {
  return (
    <div className="workspace-container flex flex-col items-start gap-4 py-16">
      <h1 className="font-display text-2xl font-bold tracking-tight">We couldn&apos;t open this analysis</h1>
      <p className="max-w-md leading-relaxed text-muted">
        Analyses are private to the browser that started them. Start a new one to see your workspace.
      </p>
      <Link href="/#start" className={buttonStyles.primary}>
        Start a new analysis
      </Link>
    </div>
  );
}
