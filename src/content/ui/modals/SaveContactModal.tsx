import { useEffect, useState } from 'react';
import { getContactNotes, saveContactNote } from '@shared/storage';
import { buildVCard } from '@shared/vcard';
import type { ActiveChatInfo } from '@shared/types';

interface Props {
  chatInfo: ActiveChatInfo | null;
  onClose: () => void;
  onToast: (title: string, message?: string, tone?: 'info' | 'success' | 'error') => void;
}

export function SaveContactModal({ chatInfo, onClose, onToast }: Props) {
  const [name, setName] = useState(chatInfo?.name || '');
  const [phone, setPhone] = useState(chatInfo?.phone || '');
  const [company, setCompany] = useState('');
  const [email, setEmail] = useState('');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!chatInfo?.id) return;
    getContactNotes().then((all) => {
      const n = all[chatInfo.id];
      if (n) {
        if (n.name) setName(n.name);
        if (n.phone) setPhone(n.phone);
        if (n.company) setCompany(n.company);
        if (n.email) setEmail(n.email);
        if (n.notes) setNotes(n.notes);
      }
    });
  }, [chatInfo?.id]);

  const handleSave = async (downloadVcf: boolean) => {
    if (!name.trim() && !phone.trim()) {
      onToast('Preencha nome ou telefone', undefined, 'error');
      return;
    }
    const chatId = chatInfo?.id || phone.replace(/\D/g, '');
    await saveContactNote({
      chatId,
      name: name.trim(),
      phone: phone.trim(),
      company: company.trim(),
      email: email.trim(),
      notes: notes.trim(),
      updatedAt: Date.now()
    });

    if (downloadVcf) {
      const vcard = buildVCard({ name, phone, company, email, notes });
      const blob = new Blob([vcard.content], { type: 'text/vcard;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = vcard.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      onToast('vCard baixado!', vcard.filename, 'success');
    } else {
      onToast('Contato salvo localmente', name || phone, 'success');
    }
    onClose();
  };

  return (
    <div className="wap-backdrop" onClick={onClose}>
      <div className="wap-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wap-header">
          <h3>👤 Salvar Contato</h3>
          <button className="wap-close" onClick={onClose}>×</button>
        </div>
        <div className="wap-body">
          <div className="wap-grid-2">
            <div>
              <label className="wap-label">Nome</label>
              <input className="wap-input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className="wap-label">Telefone</label>
              <input className="wap-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+5511999999999" />
            </div>
          </div>
          <div className="wap-grid-2">
            <div>
              <label className="wap-label">Empresa</label>
              <input className="wap-input" value={company} onChange={(e) => setCompany(e.target.value)} />
            </div>
            <div>
              <label className="wap-label">E-mail</label>
              <input className="wap-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
          </div>
          <div>
            <label className="wap-label">Observações</label>
            <textarea className="wap-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <div className="wap-footer">
          <button className="wap-btn wap-btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="wap-btn wap-btn-secondary" onClick={() => handleSave(false)}>
            Salvar Nota
          </button>
          <button className="wap-btn wap-btn-primary" onClick={() => handleSave(true)}>
            Salvar + Baixar .vcf
          </button>
        </div>
      </div>
    </div>
  );
}
