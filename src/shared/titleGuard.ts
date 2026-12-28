/**
 * Removes unread counter prefixes from WhatsApp Web tab titles.
 * Examples:
 *  "(3) WhatsApp" -> "WhatsApp"
 *  "(99+) WhatsApp Business" -> "WhatsApp Business"
 *  "• (12) WhatsApp" -> "WhatsApp"
 */
export function stripUnreadCountFromTitle(title: string): string {
  const raw = String(title ?? '');
  const cleaned = raw
    .replace(/^(?:[\s•*·-]*\(\s*\d+\+?\s*\)\s*)+/g, '')
    .replace(/^[\s•·]+/, '')
    .trim();
  return cleaned || 'WhatsApp';
}
