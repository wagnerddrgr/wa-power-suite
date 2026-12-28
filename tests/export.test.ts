import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import {
  buildExportDataset,
  generateExportArtifact,
  getAvailableCountries,
  serializeCsv,
  serializeXlsx
} from '@shared/export';
import type { WaExportSnapshot } from '@shared/types';

const sampleSnapshot: WaExportSnapshot = {
  collectedAt: Date.now(),
  source: 'hybrid',
  contacts: [
    {
      id: '5511999991111@c.us',
      name: 'Maria Silva',
      pushName: 'Maria',
      phone: '5511999991111',
      isMyContact: true,
      isBusiness: false,
      hasChat: true,
      isGroup: false,
      labels: ['lbl-vip'],
      lastMessageAt: new Date('2026-10-10T12:00:00Z').getTime(),
      unreadCount: 2,
      isPinned: true
    },
    {
      id: '351912345678@c.us',
      name: '',
      pushName: 'João PT',
      phone: '351912345678',
      isMyContact: false,
      isBusiness: false,
      hasChat: true,
      isGroup: false,
      labels: ['lbl-lead'],
      lastMessageAt: new Date('2026-10-12T15:00:00Z').getTime(),
      unreadCount: 0,
      isPinned: false
    },
    {
      id: '14155550123@c.us',
      name: 'Alex USA',
      pushName: 'Alex',
      phone: '14155550123',
      isMyContact: true,
      isBusiness: true,
      hasChat: false,
      isGroup: false,
      labels: []
    }
  ],
  chats: [
    {
      id: '5511999991111@c.us',
      name: 'Maria Silva',
      phone: '5511999991111',
      isGroup: false,
      isMyContact: true,
      isPinned: true,
      unreadCount: 2,
      labels: ['lbl-vip'],
      lastMessageAt: new Date('2026-10-10T12:00:00Z').getTime()
    },
    {
      id: '351912345678@c.us',
      name: 'João PT',
      phone: '351912345678',
      isGroup: false,
      isMyContact: false,
      isPinned: false,
      unreadCount: 0,
      labels: ['lbl-lead'],
      lastMessageAt: new Date('2026-10-12T15:00:00Z').getTime()
    },
    {
      id: '12036300001@g.us',
      name: 'Equipe Vendas',
      phone: '',
      isGroup: true,
      isMyContact: false,
      isPinned: false,
      unreadCount: 0,
      labels: ['lbl-vip']
    }
  ],
  groups: [
    {
      id: '12036300001@g.us',
      subject: 'Equipe Vendas',
      description: 'Grupo "VIP" & Metas',
      ownerId: '5511999991111@c.us',
      memberCount: 2,
      isAnnounce: false,
      members: [
        { id: '5511999991111@c.us', phone: '5511999991111', name: 'Maria Silva', isAdmin: true, isSuperAdmin: true },
        { id: '351912345678@c.us', phone: '351912345678', name: 'João PT', isAdmin: false, isSuperAdmin: false }
      ]
    },
    {
      id: '12036300002@g.us',
      subject: 'Suporte',
      description: 'Suporte técnico',
      ownerId: '14155550123@c.us',
      memberCount: 1,
      members: [
        { id: '14155550123@c.us', phone: '14155550123', name: 'Alex USA', isAdmin: true, isSuperAdmin: true }
      ]
    }
  ],
  labels: [
    { id: 'lbl-vip', name: 'VIP', color: '#00a884', chatIds: ['5511999991111@c.us', '12036300001@g.us'] },
    { id: 'lbl-lead', name: 'Lead Novo', color: '#ff9800', chatIds: ['351912345678@c.us'] }
  ],
  messages: [
    {
      id: 'm1',
      chatId: '5511999991111@c.us',
      chatName: 'Maria Silva',
      senderId: '5511999991111@c.us',
      senderName: 'Maria Silva',
      fromMe: false,
      type: 'chat',
      body: 'Olá, quero orçamento',
      timestamp: new Date(2026, 9, 5, 10, 30, 0).getTime()
    },
    {
      id: 'm2',
      chatId: '5511999991111@c.us',
      chatName: 'Maria Silva',
      senderId: 'me',
      senderName: 'Eu',
      fromMe: true,
      type: 'chat',
      body: 'Segue proposta, com vírgula\ne quebra de linha',
      timestamp: new Date(2026, 9, 10, 14, 0, 0).getTime()
    },
    {
      id: 'm3',
      chatId: '351912345678@c.us',
      chatName: 'João PT',
      senderId: '351912345678@c.us',
      senderName: 'João PT',
      fromMe: false,
      type: 'chat',
      body: 'Mensagem antiga fora do período',
      timestamp: new Date(2026, 0, 2, 9, 0, 0).getTime()
    }
  ]
};

describe('export filters', () => {
  it('exports all contacts', () => {
    const ds = buildExportDataset(sampleSnapshot, { mode: 'contacts_all', format: 'csv' });
    expect(ds.rows).toHaveLength(3);
  });

  it('exports saved contacts with chat', () => {
    const ds = buildExportDataset(sampleSnapshot, { mode: 'contacts_with_chat', format: 'csv' });
    expect(ds.rows).toHaveLength(1);
    expect(ds.rows[0].Telefone).toBe('5511999991111');
  });

  it('exports unsaved contacts with chat', () => {
    const ds = buildExportDataset(sampleSnapshot, { mode: 'contacts_unsaved_with_chat', format: 'csv' });
    expect(ds.rows).toHaveLength(1);
    expect(ds.rows[0].Telefone).toBe('351912345678');
  });

  it('exports selected group info and members', () => {
    const info = buildExportDataset(sampleSnapshot, {
      mode: 'groups_info',
      format: 'json',
      selectedGroupIds: ['12036300001@g.us']
    });
    expect(info.rows).toHaveLength(1);
    expect(info.rows[0]['Nome do Grupo']).toBe('Equipe Vendas');

    const members = buildExportDataset(sampleSnapshot, {
      mode: 'groups_members',
      format: 'json',
      selectedGroupIds: ['12036300001@g.us']
    });
    expect(members.rows).toHaveLength(2);
  });

  it('exports selected labels', () => {
    const ds = buildExportDataset(sampleSnapshot, {
      mode: 'labels_selected',
      format: 'csv',
      selectedLabelIds: ['lbl-vip']
    });
    expect(ds.rows).toHaveLength(2);
    expect(ds.rows.every((r) => r.Etiqueta === 'VIP')).toBe(true);
  });

  it('exports all countries and selected countries', () => {
    const avail = getAvailableCountries(sampleSnapshot);
    expect(avail.map((c) => c.ddi)).toEqual(expect.arrayContaining(['55', '351', '1']));

    const all = buildExportDataset(sampleSnapshot, { mode: 'countries_all', format: 'csv' });
    expect(all.rows).toHaveLength(3);

    const sel = buildExportDataset(sampleSnapshot, {
      mode: 'countries_selected',
      format: 'csv',
      selectedDdis: ['55', '351']
    });
    expect(sel.rows).toHaveLength(2);
  });

  it('exports messages filtered by period and chat', () => {
    const ds = buildExportDataset(sampleSnapshot, {
      mode: 'messages_period',
      format: 'json',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      chatId: '5511999991111@c.us'
    });
    expect(ds.rows).toHaveLength(2);
  });
});

describe('serializers', () => {
  it('serializes CSV with UTF-8 BOM and RFC 4180 escaping', () => {
    const ds = buildExportDataset(sampleSnapshot, { mode: 'messages_period', format: 'csv' });
    const csv = serializeCsv(ds);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"Segue proposta, com vírgula\ne quebra de linha"');
  });

  it('serializes valid XLSX archive without eval', () => {
    const ds = buildExportDataset(sampleSnapshot, {
      mode: 'groups_info',
      format: 'xlsx',
      selectedGroupIds: ['12036300001@g.us']
    });
    const bytes = serializeXlsx(ds);
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        '[Content_Types].xml',
        '_rels/.rels',
        'xl/workbook.xml',
        'xl/_rels/workbook.xml.rels',
        'xl/styles.xml',
        'xl/worksheets/sheet1.xml'
      ])
    );
    const sheetXml = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheetXml).toContain('Equipe Vendas');
    expect(sheetXml).toContain('Grupo &quot;VIP&quot; &amp; Metas');
  });

  it('generates JSON export artifact', () => {
    const art = generateExportArtifact(sampleSnapshot, {
      mode: 'contacts_all',
      format: 'json'
    });
    const parsed = JSON.parse(String(art.data));
    expect(parsed.total).toBe(3);
    expect(art.filename.endsWith('.json')).toBe(true);
  });
});
