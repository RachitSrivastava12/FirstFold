/** Shared button looks, so links and buttons stay visually identical. */
export const buttonStyles = {
  primary:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 text-[0.9375rem] font-semibold text-cream transition-[background-color,transform] duration-200 hover:bg-ink/85 active:scale-[0.98]",
  secondary:
    "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-ink/15 bg-white px-5 text-[0.9375rem] font-semibold text-ink transition-[border-color,transform] duration-200 hover:border-ink/40 active:scale-[0.98]",
} as const;
