import { describe, expect, it } from 'vitest';
import { parsePhoneCountry } from '@shared/countries';
import { DEFAULT_SETTINGS, mergeSettings } from '@shared/defaults';
import { stripUnreadCountFromTitle } from '@shared/titleGuard';
import { buildVCard } from '@shared/vcard';

describe('shared utils', () => {
  it('parses phone numbers and DDI countries', () => {
    const br = parsePhoneCountry('5511999998888@c.us');
    expect(br.ddi).toBe('55');
    expect(br.countryCode).toBe('BR');

    const pt = parsePhoneCountry('+351 912 345 678');
    expect(pt.ddi).toBe('351');
    expect(pt.countryCode).toBe('PT');

    const us = parsePhoneCountry('14155550100');
    expect(us.ddi).toBe('1');
    expect(us.countryCode).toBe('US');

    const ar = parsePhoneCountry('5491112345678');
    expect(ar.ddi).toBe('54');
    expect(ar.countryCode).toBe('AR');

    const invalid = parsePhoneCountry('123');
    expect(invalid.ddi).toBe('');
  });

  it('builds valid vCard 3.0', () => {
    const v = buildVCard({
      name: 'João; Silva',
      phone: '5511999998888',
      company: 'Acme, Ltda',
      email: 'joao@acme.com',
      notes: 'Linha 1\nLinha 2'
    });
    expect(v.content).toContain('BEGIN:VCARD');
    expect(v.content).toContain('VERSION:3.0');
    expect(v.content).toContain('FN:João\\; Silva');
    expect(v.content).toContain('TEL;TYPE=CELL:+5511999998888');
    expect(v.content).toContain('ORG:Acme\\, Ltda');
    expect(v.content).toContain('NOTE:Linha 1\\nLinha 2');
    expect(v.content).toContain('END:VCARD');
    expect(v.filename.endsWith('.vcf')).toBe(true);
  });

  it('strips unread counters from WhatsApp Web titles', () => {
    expect(stripUnreadCountFromTitle('(3) WhatsApp')).toBe('WhatsApp');
    expect(stripUnreadCountFromTitle('(99+) WhatsApp Business')).toBe('WhatsApp Business');
    expect(stripUnreadCountFromTitle('• (12) WhatsApp')).toBe('WhatsApp');
    expect(stripUnreadCountFromTitle('WhatsApp')).toBe('WhatsApp');
  });

  it('deep-merges settings keeping new defaults', () => {
    const merged = mergeSettings({
      privacy: { ...DEFAULT_SETTINGS.privacy, blurContactNames: true }
    });
    expect(merged.privacy.blurContactNames).toBe(true);
    expect(merged.privacy.recoverDeletedMessages).toBe(true);
    expect(merged.buttons.likeButton).toBe(true);
    expect(merged.ai.translationEngine).toBe('google_free');
  });
});
