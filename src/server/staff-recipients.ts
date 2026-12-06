/**
 * Normalises and de-duplicates staff email addresses, ignoring blanks. Used by
 * both the new-booking and booking-change notifications so an owner who also
 * styles never receives the same message twice.
 */
export function staffRecipientEmails(
  candidates: Array<string | null | undefined>,
): string[] {
  const seen = new Set<string>();
  const recipients: string[] = [];

  for (const candidate of candidates) {
    const email = candidate?.trim();
    if (!email) continue;

    const key = email.toLowerCase();
    if (seen.has(key)) continue;

    seen.add(key);
    recipients.push(email);
  }

  return recipients;
}
