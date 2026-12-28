export interface VCardInput {
  name: string;
  phone: string;
  company?: string;
  email?: string;
  notes?: string;
}

function escapeVCardValue(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

export function buildVCard(input: VCardInput): { content: string; filename: string } {
  const cleanName = (input.name || input.phone || 'Contato').trim();
  const digits = (input.phone || '').replace(/[^\d+]/g, '');
  const tel = digits.startsWith('+') ? digits : digits ? `+${digits}` : '';

  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${escapeVCardValue(cleanName)}`,
    `N:;${escapeVCardValue(cleanName)};;;`
  ];

  if (tel) {
    lines.push(`TEL;TYPE=CELL:${tel}`);
  }
  if (input.company?.trim()) {
    lines.push(`ORG:${escapeVCardValue(input.company.trim())}`);
  }
  if (input.email?.trim()) {
    lines.push(`EMAIL;TYPE=INTERNET:${escapeVCardValue(input.email.trim())}`);
  }
  if (input.notes?.trim()) {
    lines.push(`NOTE:${escapeVCardValue(input.notes.trim())}`);
  }

  lines.push('END:VCARD');

  const safeFile =
    cleanName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60) || 'contato';

  return {
    content: lines.join('\r\n') + '\r\n',
    filename: `${safeFile}.vcf`
  };
}
