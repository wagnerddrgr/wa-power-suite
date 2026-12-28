import { parsePhoneCountry } from '../countries';
import type { ExportDataset, ExportRequest, WaExportSnapshot } from '../types';

function formatIsoDateTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '';
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

function parseDateBound(dateStr: string | undefined, endOfDay: boolean): number | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  if (endOfDay) {
    return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
  }
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

function uniqueContactNumbers(snapshot: WaExportSnapshot) {
  const byId = new Map<string, WaExportSnapshot['contacts'][number]>();
  for (const c of snapshot.contacts) {
    if (c.isGroup) continue;
    byId.set(c.id, { ...c });
  }
  // Ensure chats without contact entries are also represented
  for (const ch of snapshot.chats) {
    if (ch.isGroup) continue;
    const existing = byId.get(ch.id);
    if (existing) {
      existing.hasChat = true;
      existing.unreadCount = ch.unreadCount;
      existing.isPinned = ch.isPinned;
      existing.lastMessageAt = ch.lastMessageAt ?? existing.lastMessageAt;
      existing.labels = Array.from(new Set([...(existing.labels || []), ...(ch.labels || [])]));
    } else {
      byId.set(ch.id, {
        id: ch.id,
        name: ch.name,
        pushName: ch.name,
        phone: ch.phone,
        isMyContact: ch.isMyContact,
        isBusiness: false,
        hasChat: true,
        isGroup: false,
        labels: [...(ch.labels || [])],
        lastMessageAt: ch.lastMessageAt,
        unreadCount: ch.unreadCount,
        isPinned: ch.isPinned
      });
    }
  }
  return Array.from(byId.values());
}

export function buildExportDataset(
  snapshot: WaExportSnapshot,
  request: ExportRequest
): ExportDataset {
  const labelMap = new Map(snapshot.labels.map((l) => [l.id, l.name]));
  const formatLabels = (ids: string[]) =>
    ids.map((id) => labelMap.get(id) || id).filter(Boolean).join('; ');

  const allContacts = uniqueContactNumbers(snapshot);

  switch (request.mode) {
    case 'contacts_all': {
      const headers = [
        'Nome',
        'Nome no Perfil',
        'Telefone',
        'DDI',
        'País',
        'Contato Salvo',
        'Possui Conversa',
        'Comercial',
        'Etiquetas',
        'Última Mensagem'
      ];
      const rows = allContacts.map((c) => {
        const p = parsePhoneCountry(c.phone || c.id);
        return {
          Nome: c.name || c.pushName || p.formatted,
          'Nome no Perfil': c.pushName || '',
          Telefone: p.normalized,
          DDI: p.ddi ? `+${p.ddi}` : '',
          País: p.countryName,
          'Contato Salvo': c.isMyContact ? 'Sim' : 'Não',
          'Possui Conversa': c.hasChat ? 'Sim' : 'Não',
          Comercial: c.isBusiness ? 'Sim' : 'Não',
          Etiquetas: formatLabels(c.labels || []),
          'Última Mensagem': formatIsoDateTime(c.lastMessageAt)
        };
      });
      return {
        sheetName: 'Contatos',
        filenameBase: 'whatsapp-contatos-todos',
        headers,
        rows
      };
    }

    case 'contacts_with_chat': {
      const filtered = allContacts.filter((c) => c.hasChat && c.isMyContact);
      const headers = [
        'Nome',
        'Telefone',
        'DDI',
        'País',
        'Não Lidas',
        'Fixada',
        'Etiquetas',
        'Última Mensagem'
      ];
      const rows = filtered.map((c) => {
        const p = parsePhoneCountry(c.phone || c.id);
        return {
          Nome: c.name || c.pushName || p.formatted,
          Telefone: p.normalized,
          DDI: p.ddi ? `+${p.ddi}` : '',
          País: p.countryName,
          'Não Lidas': c.unreadCount ?? 0,
          Fixada: c.isPinned ? 'Sim' : 'Não',
          Etiquetas: formatLabels(c.labels || []),
          'Última Mensagem': formatIsoDateTime(c.lastMessageAt)
        };
      });
      return {
        sheetName: 'Contatos com Conversa',
        filenameBase: 'whatsapp-contatos-com-conversa',
        headers,
        rows
      };
    }

    case 'contacts_unsaved_with_chat': {
      const filtered = allContacts.filter((c) => c.hasChat && !c.isMyContact);
      const headers = [
        'Nome no Perfil',
        'Telefone',
        'DDI',
        'País',
        'Não Lidas',
        'Etiquetas',
        'Última Mensagem'
      ];
      const rows = filtered.map((c) => {
        const p = parsePhoneCountry(c.phone || c.id);
        return {
          'Nome no Perfil': c.pushName || c.name || '',
          Telefone: p.normalized,
          DDI: p.ddi ? `+${p.ddi}` : '',
          País: p.countryName,
          'Não Lidas': c.unreadCount ?? 0,
          Etiquetas: formatLabels(c.labels || []),
          'Última Mensagem': formatIsoDateTime(c.lastMessageAt)
        };
      });
      return {
        sheetName: 'Não Salvos com Conversa',
        filenameBase: 'whatsapp-nao-salvos-com-conversa',
        headers,
        rows
      };
    }

    case 'groups_info': {
      const selected = new Set(request.selectedGroupIds || []);
      const groups =
        selected.size > 0
          ? snapshot.groups.filter((g) => selected.has(g.id))
          : snapshot.groups;
      const headers = [
        'ID do Grupo',
        'Nome do Grupo',
        'Descrição',
        'Total de Membros',
        'Admins',
        'Somente Admins Enviam',
        'Criador',
        'Criado Em'
      ];
      const rows = groups.map((g) => ({
        'ID do Grupo': g.id,
        'Nome do Grupo': g.subject,
        Descrição: g.description || '',
        'Total de Membros': g.memberCount || g.members.length,
        Admins: g.members.filter((m) => m.isAdmin || m.isSuperAdmin).length,
        'Somente Admins Enviam': g.isAnnounce ? 'Sim' : 'Não',
        Criador: g.ownerId || '',
        'Criado Em': formatIsoDateTime(g.createdAt)
      }));
      return {
        sheetName: 'Grupos Info',
        filenameBase: 'whatsapp-grupos-informacoes',
        headers,
        rows
      };
    }

    case 'groups_members': {
      const selected = new Set(request.selectedGroupIds || []);
      const groups =
        selected.size > 0
          ? snapshot.groups.filter((g) => selected.has(g.id))
          : snapshot.groups;
      const headers = [
        'ID do Grupo',
        'Nome do Grupo',
        'Nome do Membro',
        'Telefone',
        'DDI',
        'País',
        'Administrador',
        'Super Admin'
      ];
      const rows: ExportDataset['rows'] = [];
      for (const g of groups) {
        for (const m of g.members) {
          const p = parsePhoneCountry(m.phone || m.id);
          rows.push({
            'ID do Grupo': g.id,
            'Nome do Grupo': g.subject,
            'Nome do Membro': m.name || '',
            Telefone: p.normalized,
            DDI: p.ddi ? `+${p.ddi}` : '',
            País: p.countryName,
            Administrador: m.isAdmin || m.isSuperAdmin ? 'Sim' : 'Não',
            'Super Admin': m.isSuperAdmin ? 'Sim' : 'Não'
          });
        }
      }
      return {
        sheetName: 'Membros de Grupos',
        filenameBase: 'whatsapp-grupos-membros',
        headers,
        rows
      };
    }

    case 'labels_selected': {
      const selected = new Set(request.selectedLabelIds || []);
      const labels =
        selected.size > 0
          ? snapshot.labels.filter((l) => selected.has(l.id))
          : snapshot.labels;
      const contactById = new Map(allContacts.map((c) => [c.id, c]));
      const chatById = new Map(snapshot.chats.map((c) => [c.id, c]));

      const headers = [
        'Etiqueta',
        'Tipo',
        'Nome',
        'Telefone',
        'DDI',
        'País',
        'Contato Salvo',
        'Última Mensagem'
      ];
      const rows: ExportDataset['rows'] = [];
      const seen = new Set<string>();

      for (const lbl of labels) {
        for (const chatId of lbl.chatIds) {
          const key = `${lbl.id}::${chatId}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const chat = chatById.get(chatId);
          const contact = contactById.get(chatId);
          const isGroup = chat?.isGroup ?? chatId.endsWith('@g.us');
          const p = isGroup
            ? { normalized: '', ddi: '', countryName: '' }
            : parsePhoneCountry(contact?.phone || chat?.phone || chatId);
          rows.push({
            Etiqueta: lbl.name,
            Tipo: isGroup ? 'Grupo' : 'Contato',
            Nome: contact?.name || chat?.name || contact?.pushName || p.normalized || chatId,
            Telefone: p.normalized,
            DDI: p.ddi ? `+${p.ddi}` : '',
            País: p.countryName,
            'Contato Salvo': isGroup ? '-' : contact?.isMyContact ? 'Sim' : 'Não',
            'Última Mensagem': formatIsoDateTime(chat?.lastMessageAt ?? contact?.lastMessageAt)
          });
        }
      }

      // Also include any contact/chat whose .labels contains the selected label id
      for (const c of allContacts) {
        for (const lblId of c.labels || []) {
          if (selected.size > 0 && !selected.has(lblId)) continue;
          const lblName = labelMap.get(lblId);
          if (!lblName) continue;
          const key = `${lblId}::${c.id}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const p = parsePhoneCountry(c.phone || c.id);
          rows.push({
            Etiqueta: lblName,
            Tipo: 'Contato',
            Nome: c.name || c.pushName || p.formatted,
            Telefone: p.normalized,
            DDI: p.ddi ? `+${p.ddi}` : '',
            País: p.countryName,
            'Contato Salvo': c.isMyContact ? 'Sim' : 'Não',
            'Última Mensagem': formatIsoDateTime(c.lastMessageAt)
          });
        }
      }

      return {
        sheetName: 'Etiquetas',
        filenameBase: 'whatsapp-etiquetas',
        headers,
        rows
      };
    }

    case 'countries_all':
    case 'countries_selected': {
      const selectedDdis = new Set(
        (request.selectedDdis || []).map((d) => d.replace(/\D/g, '')).filter(Boolean)
      );
      const headers = [
        'País',
        'Código ISO',
        'DDI',
        'Telefone',
        'Formatado',
        'Nome',
        'Contato Salvo',
        'Possui Conversa'
      ];
      const rows: ExportDataset['rows'] = [];

      for (const c of allContacts) {
        const p = parsePhoneCountry(c.phone || c.id);
        if (!p.normalized) continue;
        if (request.mode === 'countries_selected' && selectedDdis.size > 0) {
          if (!selectedDdis.has(p.ddi)) continue;
        }
        rows.push({
          País: p.countryName,
          'Código ISO': p.countryCode,
          DDI: p.ddi ? `+${p.ddi}` : '',
          Telefone: p.normalized,
          Formatado: p.formatted,
          Nome: c.name || c.pushName || '',
          'Contato Salvo': c.isMyContact ? 'Sim' : 'Não',
          'Possui Conversa': c.hasChat ? 'Sim' : 'Não'
        });
      }

      rows.sort((a, b) => String(a.País).localeCompare(String(b.País)));

      return {
        sheetName: 'Países',
        filenameBase:
          request.mode === 'countries_all'
            ? 'whatsapp-paises-todos'
            : 'whatsapp-paises-selecionados',
        headers,
        rows
      };
    }

    case 'messages_period': {
      const startTs = parseDateBound(request.startDate, false);
      const endTs = parseDateBound(request.endDate, true);
      const targetChatId = request.chatId?.trim() || '';

      const filtered = snapshot.messages
        .filter((m) => {
          if (targetChatId && m.chatId !== targetChatId) return false;
          if (startTs !== null && m.timestamp < startTs) return false;
          if (endTs !== null && m.timestamp > endTs) return false;
          return true;
        })
        .sort((a, b) => a.timestamp - b.timestamp);

      const headers = [
        'Data/Hora',
        'Conversa',
        'ID da Conversa',
        'Remetente',
        'Direção',
        'Tipo',
        'Mensagem'
      ];
      const rows = filtered.map((m) => ({
        'Data/Hora': formatIsoDateTime(m.timestamp),
        Conversa: m.chatName || m.chatId,
        'ID da Conversa': m.chatId,
        Remetente: m.fromMe ? 'Você' : m.senderName || m.senderId,
        Direção: m.fromMe ? 'Enviada' : 'Recebida',
        Tipo: m.type || 'chat',
        Mensagem: m.body || ''
      }));

      const rangeSuffix =
        request.startDate || request.endDate
          ? `-${request.startDate || 'inicio'}_a_${request.endDate || 'fim'}`
          : '';

      return {
        sheetName: 'Mensagens',
        filenameBase: `whatsapp-mensagens${rangeSuffix}`,
        headers,
        rows
      };
    }
  }
}

export function getAvailableCountries(snapshot: WaExportSnapshot) {
  const counts = new Map<string, { ddi: string; code: string; name: string; count: number }>();
  for (const c of uniqueContactNumbers(snapshot)) {
    const p = parsePhoneCountry(c.phone || c.id);
    if (!p.ddi) continue;
    const prev = counts.get(p.ddi);
    if (prev) {
      prev.count += 1;
    } else {
      counts.set(p.ddi, {
        ddi: p.ddi,
        code: p.countryCode,
        name: p.countryName,
        count: 1
      });
    }
  }
  return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}
