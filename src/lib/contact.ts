/** The public contact inbox, only when a real one is configured (NEXT_PUBLIC_CONTACT_EMAIL). */
export function contactEmail(): string | null {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}
