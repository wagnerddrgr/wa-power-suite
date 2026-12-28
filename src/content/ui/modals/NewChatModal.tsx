import { useMemo, useState } from 'react';
import { COUNTRIES } from '@shared/countries';
import { waBridge } from '../../bridge';

interface Props {
  onClose: () => void;
  onToast: (title: string, message?: string, tone?: 'info' | 'success' | 'error') => void;
}

export function NewChatModal({ onClose, onToast }: Props) {
  const [ddi, setDdi] = useState('55');
  const [ddiSearch, setDdiSearch] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);

  const filteredCountries = useMemo(() => {
    const q = ddiSearch.trim().toLowerCase();
    if (!q) return COUNTRIES.slice(0, 60);
    return COUNTRIES.filter(
      (c) => c.name.toLowerCase().includes(q) || c.ddi.includes(q) || c.code.toLowerCase().includes(q)
    );
  }, [ddiSearch]);

  const handleOpen = async () => {
    const localDigits = phone.replace(/\D/g, '');
    if (!localDigits) {
      onToast('Informe o número', 'Digite DDD + telefone.', 'error');
      return;
    }
    const fullNumber = localDigits.startsWith(ddi) && localDigits.length > 11 ? localDigits : `${ddi}${localDigits}`;
    setLoading(true);
    try {
      await waBridge.openChatByPhone(fullNumber, message);
      onToast('Abrindo conversa', `+${fullNumber}`, 'success');
      onClose();
    } catch (err) {
      onToast('Erro ao abrir conversa', err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="wap-backdrop" onClick={onClose}>
      <div className="wap-modal" onClick={(e) => e.stopPropagation()}>
        <div className="wap-header">
          <h3>➕ Iniciar Nova Conversa (Não Contato)</h3>
          <button className="wap-close" onClick={onClose}>×</button>
        </div>
        <div className="wap-body">
          <div>
            <label className="wap-label">Filtrar país / DDI</label>
            <input
              className="wap-input"
              value={ddiSearch}
              onChange={(e) => setDdiSearch(e.target.value)}
              placeholder="Ex: Brasil, Portugal, 351..."
            />
          </div>
          <div className="wap-grid-2">
            <div>
              <label className="wap-label">País (DDI)</label>
              <select className="wap-select" value={ddi} onChange={(e) => setDdi(e.target.value)}>
                {filteredCountries.map((c) => (
                  <option key={`${c.code}-${c.ddi}`} value={c.ddi}>
                    +{c.ddi} {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="wap-label">Número (DDD + telefone)</label>
              <input
                className="wap-input"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="11999999999"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleOpen();
                }}
              />
            </div>
          </div>
          <div>
            <label className="wap-label">Mensagem inicial (opcional)</label>
            <textarea
              className="wap-textarea"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Olá, tudo bem?"
            />
          </div>
        </div>
        <div className="wap-footer">
          <button className="wap-btn wap-btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="wap-btn wap-btn-primary" disabled={loading} onClick={handleOpen}>
            {loading ? 'Abrindo...' : 'Iniciar Conversa'}
          </button>
        </div>
      </div>
    </div>
  );
}
