import { FileText } from "lucide-react";
import { plural } from "@/lib/workspace/format";

/** "Based on 3 pages", linking to the evidence panel at the bottom of the page. */
export function PagesMeta({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <a href="#evidence" className="inline-flex min-h-9 items-center gap-1.5 text-muted underline-offset-4 hover:text-ink hover:underline">
      <FileText aria-hidden="true" className="size-3.5" />
      Based on {plural(count, "page")}
    </a>
  );
}
