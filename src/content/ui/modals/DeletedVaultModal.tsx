import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sanitizeDeletedRecordDisplay } from '@shared/mediaUtils';
import {
  clearDeletedMessages,
  deleteDeletedMessage,
  getDeletedMediaBlob,
  listDeletedMessages,
  markAllDeletedMessagesViewed,
  markDeletedMessagesViewed
} from '@shared/vaultDb';
import {
  applyViewedIds,
  countUnreadRecords,
  formatDeletedOrigin,
  isDeletedRecordUnread,
  recordRequiresMediaReveal
} from '@shared/vaultUtils';
import type { DeletedMessageRecord, DeletedMessageType } from '@shared/types';
import { updateVaultBadge } from '../../domEnhancements';

interface Props {
  onClose: () => void;
  onToast: (title: string, message?: string, tone?: 'info' | 'success' | 'error') => void;
}

type VaultFilter = 'all' | 'unread' | DeletedMessageType;

const TYPE_LABELS: Record<DeletedMessageType, string> = {
  text: 'Texto',
  ptt: 'Voz',
  audio: 'Áudio',
  image: 'Imagem',
  video: 'Vídeo',
  other: 'Mídia'
};

export function DeletedVaultModal({ onClose, onToast }: Props) {
  const [items, setItems] = useState<DeletedMessageRecord[]>([]);
  const [itemsLoaded, setItemsLoaded] = useState(false);
  const [filter, setFilter] = useState<VaultFilter>('all');
  const [search, setSearch] = useState('');
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [mediaMimes, setMediaMimes] = useState<Record<string, string>>({});
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [recentlyViewedIds, setRecentlyViewedIds] = useState<Set<string>>(() => new Set());

  const listRef = useRef<HTMLDivElement | null>(null);
  const itemsRef = useRef<DeletedMessageRecord[]>([]);
  const mediaCacheRef = useRef<Map<string, { url: string; mime: string }>>(new Map());
  const pendingMarkRef = useRef<Set<string>>(new Set());
  const intersectingIdsRef = useRef<Set<string>>(new Set());
  const viewTimersRef = useRef<Map<string, number>>(new Map());

  itemsRef.current = items;

  const load = async () => {
    const list = await listDeletedMessages();
    setItems(list);
    setItemsLoaded(true);
    updateVaultBadge().catch(() => {});
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  // Revoke all cached media ObjectURLs only when the modal unmounts
  useEffect(() => {
    return () => {
      for (const entry of mediaCacheRef.current.values()) {
        URL.revokeObjectURL(entry.url);
      }
      mediaCacheRef.current.clear();
    };
  }, []);

  const mediaIdsKey = useMemo(
    () =>
      items
        .filter((it) => it.hasMediaBlob)
        .map((it) => it.id)
        .join('|'),
    [items]
  );

  // Sync ObjectURL cache without revoking active media URLs when only viewedAt changes
  useEffect(() => {
    if (!itemsLoaded) return;
    let cancelled = false;
    const currentMediaIds = new Set(
      items.filter((it) => it.hasMediaBlob).map((it) => it.id)
    );

    for (const [id, entry] of mediaCacheRef.current.entries()) {
      if (!currentMediaIds.has(id)) {
        URL.revokeObjectURL(entry.url);
        mediaCacheRef.current.delete(id);
      }
    }

    const syncState = () => {
      const nextUrls: Record<string, string> = {};
      const nextMimes: Record<string, string> = {};
      for (const [id, entry] of mediaCacheRef.current.entries()) {
        nextUrls[id] = entry.url;
        nextMimes[id] = entry.mime;
      }
      setMediaUrls(nextUrls);
      setMediaMimes(nextMimes);
      setMediaLoaded(true);
    };

    const missingIds = Array.from(currentMediaIds).filter((id) => !mediaCacheRef.current.has(id));
    if (missingIds.length === 0) {
      syncState();
      return;
    }

    setMediaLoaded(false);
    (async () => {
      for (const id of missingIds) {
        if (cancelled) break;
        const m = await getDeletedMediaBlob(id).catch(() => undefined);
        if (cancelled) break;
        if (m?.blob && !mediaCacheRef.current.has(id)) {
          const item = itemsRef.current.find((x) => x.id === id);
          const url = URL.createObjectURL(m.blob);
          const mime = (m.blob.type || m.mimetype || item?.mimetype || '')
            .split(';')[0]
            .trim()
            .toLowerCase();
          mediaCacheRef.current.set(id, { url, mime });
        }
      }
      if (!cancelled) {
        syncState();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [itemsLoaded, mediaIdsKey]);

  const markIdsViewed = useCallback(async (ids: string[]) => {
    const toMark = Array.from(new Set(ids)).filter((id) => {
      if (pendingMarkRef.current.has(id)) return false;
      const item = itemsRef.current.find((x) => x.id === id);
      return Boolean(item && isDeletedRecordUnread(item));
    });
    if (toMark.length === 0) return;

    const now = Date.now();
    for (const id of toMark) pendingMarkRef.current.add(id);
    try {
      await markDeletedMessagesViewed(toMark, now);
      setItems((prev) => applyViewedIds(prev, toMark, now));
      setRecentlyViewedIds((prev) => {
        const next = new Set(prev);
        for (const id of toMark) next.add(id);
        return next;
      });
      updateVaultBadge().catch(() => {});
    } catch {
      // Ignore storage errors silently
    } finally {
      for (const id of toMark) pendingMarkRef.current.delete(id);
    }
  }, []);

  const unreadCount = useMemo(() => countUnreadRecords(items), [items]);

  const filters: Array<{ value: VaultFilter; label: string }> = [
    { value: 'all', label: 'Todas' },
    { value: 'unread', label: unreadCount > 0 ? `Novas (${unreadCount})` : 'Novas' },
    { value: 'text', label: 'Texto' },
    { value: 'ptt', label: 'Voz' },
    { value: 'audio', label: 'Áudio' },
    { value: 'image', label: 'Imagem' },
    { value: 'video', label: 'Vídeo' }
  ];

  const filtered = items.filter((item) => {
    if (filter === 'unread') {
      if (!isDeletedRecordUnread(item) && !recentlyViewedIds.has(item.id)) return false;
    } else if (filter !== 'all' && item.type !== filter) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const clean = sanitizeDeletedRecordDisplay(item);
    const origin = formatDeletedOrigin(item);
    return (
      item.chatName.toLowerCase().includes(q) ||
      item.senderName.toLowerCase().includes(q) ||
      (item.senderPhone || '').toLowerCase().includes(q) ||
      origin.sourceBadge.toLowerCase().includes(q) ||
      origin.primaryTitle.toLowerCase().includes(q) ||
      origin.originLine.toLowerCase().includes(q) ||
      clean.text.toLowerCase().includes(q)
    );
  });

  // Automatically mark visible non-media cards (and media items without blob/preview) as viewed
  useEffect(() => {
    if (!itemsLoaded || !mediaLoaded) return;
    const container = listRef.current;
    if (!container) return;

    const autoViewIds = filtered
      .filter((item) => {
        if (!isDeletedRecordUnread(item)) return false;
        const { previewDataUrl } = sanitizeDeletedRecordDisplay(item);
        return !recordRequiresMediaReveal(item, Boolean(mediaUrls[item.id]), previewDataUrl || undefined);
      })
      .map((item) => item.id);

    if (autoViewIds.length === 0) return;

    if (typeof IntersectionObserver === 'undefined') {
      markIdsViewed(autoViewIds).catch(() => {});
      return;
    }

    const autoViewSet = new Set(autoViewIds);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const el = entry.target as HTMLElement;
          const id = el.dataset.vaultId;
          if (!id || !autoViewSet.has(id)) continue;

          if (entry.isIntersecting) {
            intersectingIdsRef.current.add(id);
            if (!viewTimersRef.current.has(id)) {
              const timer = window.setTimeout(() => {
                viewTimersRef.current.delete(id);
                intersectingIdsRef.current.delete(id);
                markIdsViewed([id]).catch(() => {});
              }, 200);
              viewTimersRef.current.set(id, timer);
            }
          } else {
            intersectingIdsRef.current.delete(id);
            const timer = viewTimersRef.current.get(id);
            if (timer !== undefined) {
              window.clearTimeout(timer);
              viewTimersRef.current.delete(id);
            }
          }
        }
      },
      { root: container, threshold: 0.5 }
    );

    const nodes = container.querySelectorAll<HTMLElement>('[data-vault-id]');
    for (const node of nodes) {
      const id = node.dataset.vaultId;
      if (id && autoViewSet.has(id)) {
        observer.observe(node);
      }
    }

    return () => {
      observer.disconnect();
      for (const timer of viewTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      viewTimersRef.current.clear();
      if (intersectingIdsRef.current.size > 0) {
        const flushIds = Array.from(intersectingIdsRef.current);
        intersectingIdsRef.current.clear();
        markIdsViewed(flushIds).catch(() => {});
      }
    };
  }, [itemsLoaded, mediaLoaded, filtered, mediaUrls, markIdsViewed]);

  const toggleExpand = (id: string) => {
    const willExpand = !expandedIds[id];
    setExpandedIds((prev) => ({ ...prev, [id]: willExpand }));
    if (willExpand) {
      markIdsViewed([id]).catch(() => {});
    }
  };

  const handleDownload = (item: DeletedMessageRecord, url: string, mime?: string) => {
    markIdsViewed([item.id]).catch(() => {});
    const cleanMime = (mime || '').toLowerCase();
    const ext = cleanMime.startsWith('image/')
      ? cleanMime.includes('png')
        ? 'png'
        : 'jpg'
      : cleanMime.includes('webm')
        ? 'webm'
        : item.type === 'video'
          ? 'mp4'
          : item.type === 'image'
            ? 'jpg'
            : item.type === 'audio' || item.type === 'ptt'
              ? 'ogg'
              : 'bin';
    const baseName = item.filename
      ? item.filename.replace(/\.[^.]+$/, '')
      : `recuperada-${item.type}-${item.id.slice(-8)}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseName}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleMarkAllViewed = async () => {
    const unreadIds = itemsRef.current.filter(isDeletedRecordUnread).map((x) => x.id);
    if (unreadIds.length === 0) return;
    const now = Date.now();
    await markAllDeletedMessagesViewed(now);
    setItems((prev) => applyViewedIds(prev, unreadIds, now));
    setRecentlyViewedIds((prev) => {
      const next = new Set(prev);
      for (const id of unreadIds) next.add(id);
      return next;
    });
    updateVaultBadge().catch(() => {});
    onToast('Cofre atualizado', 'Todos os itens foram marcados como vistos.', 'success');
  };

  const handleClear = async () => {
    await clearDeletedMessages();
    setItems([]);
    setExpandedIds({});
    setRecentlyViewedIds(new Set());
    updateVaultBadge().catch(() => {});
    onToast('Cofre limpo', undefined, 'success');
  };

  return (
    <div className="wap-backdrop" onClick={onClose}>
      <div className="wap-modal wap-modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="wap-header">
          <h3>
            Cofre de Mensagens Apagadas ({items.length})
            {unreadCount > 0 && (
              <span className="wap-badge">
                {unreadCount} {unreadCount === 1 ? 'nova' : 'novas'}
              </span>
            )}
          </h3>
          <button className="wap-close" onClick={onClose}>×</button>
        </div>
        <div className="wap-body">
          <div className="wap-info-banner">
            <strong>Como funciona:</strong> enquanto o WhatsApp Web estiver aberto, mensagens de texto, voz, imagem e vídeo apagadas pelo remetente são salvas aqui e também aparecem destacadas direto na conversa. A badge do ícone conta <strong>apenas itens novos</strong> e desconta automaticamente conforme você visualiza ou abre cada mídia.
          </div>
          <div className="wap-row">
            <input
              className="wap-input"
              placeholder="Buscar por contato, remetente ou texto..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {unreadCount > 0 && (
              <button
                className="wap-btn wap-btn-secondary wap-btn-sm"
                style={{ whiteSpace: 'nowrap' }}
                onClick={handleMarkAllViewed}
              >
                ✓ Marcar tudo como visto
              </button>
            )}
            {items.length > 0 && (
              <button
                className="wap-btn wap-btn-danger wap-btn-sm"
                style={{ whiteSpace: 'nowrap' }}
                onClick={handleClear}
              >
                Limpar tudo
              </button>
            )}
          </div>

          <div className="wap-chips">
            {filters.map((f) => (
              <button
                key={f.value}
                className={`wap-chip ${filter === f.value ? 'wap-chip-active' : ''}`}
                onClick={() => setFilter(f.value)}
              >
                {f.label}
              </button>
            ))}
          </div>

          <div
            ref={listRef}
            style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: '55vh', overflowY: 'auto' }}
          >
            {filtered.map((item) => {
              const { text, previewDataUrl } = sanitizeDeletedRecordDisplay(item);
              const blobUrl = mediaUrls[item.id];
              const blobMime = mediaMimes[item.id] || '';
              const isExpanded = Boolean(expandedIds[item.id]);
              const isUnread = isDeletedRecordUnread(item);
              const isRecentlyViewed = !isUnread && recentlyViewedIds.has(item.id);
              const isAudio = item.type === 'audio' || item.type === 'ptt';
              const isVideo = item.type === 'video';
              const isImage = item.type === 'image';
              const hasRealVideo = Boolean(isVideo && blobUrl && !blobMime.startsWith('image/'));
              const videoPreviewFallback =
                isVideo && !hasRealVideo
                  ? (blobMime.startsWith('image/') && blobUrl ? blobUrl : previewDataUrl)
                  : previewDataUrl;
              const origin = formatDeletedOrigin(item);
              const downloadTarget = hasRealVideo
                ? blobUrl
                : isVideo
                  ? videoPreviewFallback || ''
                  : blobUrl || previewDataUrl || '';
              const downloadMime = hasRealVideo
                ? blobMime || 'video/mp4'
                : isVideo
                  ? 'image/jpeg'
                  : blobMime;

              return (
                <div
                  key={item.id}
                  data-vault-id={item.id}
                  className={`wap-card ${isUnread ? 'wap-card-unread' : ''}`}
                >
                  <div className="wap-row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <strong>{origin.primaryTitle}</strong>
                      <div className="wap-muted" style={{ fontSize: 11.5, marginTop: 1 }}>
                        {origin.originLine}
                      </div>
                    </div>
                    <div className="wap-row" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {isUnread && (
                        <button
                          type="button"
                          className="wap-badge"
                          style={{ border: 'none', cursor: 'pointer' }}
                          title="Marcar como vista"
                          onClick={() => markIdsViewed([item.id]).catch(() => {})}
                        >
                          Novo ✓
                        </button>
                      )}
                      {isRecentlyViewed && (
                        <span className="wap-badge wap-badge-muted">Visto</span>
                      )}
                      <span
                        className="wap-badge"
                        style={
                          origin.sourceKind === 'status'
                            ? { background: 'rgba(139, 92, 246, 0.2)', color: '#c4b5fd' }
                            : undefined
                        }
                      >
                        {origin.sourceBadge}
                      </span>
                      <span className="wap-badge wap-badge-red">{TYPE_LABELS[item.type]}</span>
                      <button
                        className="wap-btn wap-btn-danger wap-btn-sm"
                        onClick={async () => {
                          await deleteDeletedMessage(item.id);
                          setItems((prev) => prev.filter((x) => x.id !== item.id));
                          setRecentlyViewedIds((prev) => {
                            if (!prev.has(item.id)) return prev;
                            const next = new Set(prev);
                            next.delete(item.id);
                            return next;
                          });
                          updateVaultBadge().catch(() => {});
                        }}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                  <div className="wap-muted" style={{ fontSize: 11 }}>
                    Enviada: {new Date(item.originalTimestamp).toLocaleString('pt-BR')} • Apagada:{' '}
                    {new Date(item.deletedAt).toLocaleString('pt-BR')}
                  </div>

                  {text && (
                    <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{text}</div>
                  )}

                  {(isAudio || isVideo || isImage) && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div className="wap-row" style={{ flexWrap: 'wrap' }}>
                        {isAudio && blobUrl && (
                          <button
                            className="wap-btn wap-btn-primary wap-btn-sm"
                            onClick={() => toggleExpand(item.id)}
                          >
                            {isExpanded ? 'Ocultar áudio' : '▶ Reproduzir áudio'}
                          </button>
                        )}
                        {hasRealVideo && (
                          <button
                            className="wap-btn wap-btn-primary wap-btn-sm"
                            onClick={() => toggleExpand(item.id)}
                          >
                            {isExpanded ? 'Ocultar vídeo' : '▶ Reproduzir vídeo'}
                          </button>
                        )}
                        {isVideo && !hasRealVideo && videoPreviewFallback && (
                          <button
                            className="wap-btn wap-btn-secondary wap-btn-sm"
                            onClick={() => toggleExpand(item.id)}
                          >
                            {isExpanded ? 'Ocultar prévia' : '🖼 Mostrar prévia'}
                          </button>
                        )}
                        {isImage && (blobUrl || previewDataUrl) && (
                          <button
                            className="wap-btn wap-btn-primary wap-btn-sm"
                            onClick={() => toggleExpand(item.id)}
                          >
                            {isExpanded ? 'Ocultar imagem' : '🖼 Mostrar imagem'}
                          </button>
                        )}
                        {downloadTarget && (
                          <button
                            className="wap-btn wap-btn-secondary wap-btn-sm"
                            onClick={() => handleDownload(item, downloadTarget, downloadMime)}
                          >
                            {hasRealVideo ? '⬇ Baixar vídeo' : '⬇ Baixar'}
                          </button>
                        )}
                      </div>

                      {isVideo && !hasRealVideo && (
                        <div className="wap-muted" style={{ fontSize: 11 }}>
                          {blobMime.startsWith('image/')
                            ? 'Registro salvo antes da correção (apenas prévia JPEG em cache). Envie/receba um novo vídeo para testar a reprodução completa.'
                            : videoPreviewFallback
                              ? 'Apenas prévia de baixa resolução capturada (o vídeo completo não pôde ser baixado antes de apagar).'
                              : 'Vídeo não havia sido baixado antes de ser apagado.'}
                        </div>
                      )}
                      {isAudio && !blobUrl && (
                        <div className="wap-muted" style={{ fontSize: 11 }}>
                          Áudio não pôde ser baixado antes de ser apagado.
                        </div>
                      )}
                      {isImage && !blobUrl && (
                        <div className="wap-muted" style={{ fontSize: 11 }}>
                          {previewDataUrl
                            ? 'Apenas miniatura de baixa resolução capturada (a imagem original não pôde ser baixada antes de apagar).'
                            : 'Imagem não disponível em cache.'}
                        </div>
                      )}

                      {isExpanded && isAudio && blobUrl && (
                        <audio src={blobUrl} controls autoPlay style={{ width: '100%' }} />
                      )}
                      {isExpanded && hasRealVideo && blobUrl && (
                        <video
                          src={blobUrl}
                          poster={previewDataUrl || undefined}
                          controls
                          autoPlay
                          playsInline
                          style={{ maxWidth: '100%', maxHeight: 400, borderRadius: 8 }}
                        />
                      )}
                      {isExpanded && isVideo && !hasRealVideo && videoPreviewFallback && (
                        <img
                          src={videoPreviewFallback}
                          alt="Prévia do vídeo apagado"
                          style={{ maxWidth: 160, borderRadius: 8 }}
                        />
                      )}
                      {isExpanded && isImage && blobUrl && (
                        <a href={blobUrl} target="_blank" rel="noreferrer" title="Abrir em tamanho original">
                          <img
                            src={blobUrl}
                            alt="Imagem apagada recuperada"
                            style={{ maxWidth: '100%', maxHeight: 460, borderRadius: 8, objectFit: 'contain' }}
                          />
                        </a>
                      )}
                      {isExpanded && isImage && !blobUrl && previewDataUrl && (
                        <img
                          src={previewDataUrl}
                          alt="Miniatura da imagem apagada"
                          style={{ maxWidth: 160, borderRadius: 8 }}
                        />
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="wap-muted" style={{ padding: '20px 0', textAlign: 'center' }}>
                {filter === 'unread'
                  ? 'Nenhum item novo no cofre — tudo já foi visualizado.'
                  : 'Nenhuma mensagem apagada capturada neste filtro ainda.'}
              </div>
            )}
          </div>
        </div>
        <div className="wap-footer">
          <button className="wap-btn wap-btn-secondary" onClick={onClose}>Fechar</button>
        </div>
      </div>
    </div>
  );
}
