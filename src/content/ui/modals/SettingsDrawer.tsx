import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { DashboardApp } from '../../../ui/DashboardApp';
import uiCss from '../../../ui/ui.css?inline';

interface Props {
  onClose: () => void;
  onOpenVault: () => void;
  onOpenCallRecordings: () => void;
}

export function SettingsDrawer({ onClose, onOpenVault, onOpenCallRecordings }: Props) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const mountedAtRef = useRef(Date.now());
  const [portalRoot, setPortalRoot] = useState<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '';

    const style = document.createElement('style');
    style.textContent =
      ':host { all: initial; display: block; width: 100%; height: 100%; font-size: 16px; }\n' +
      '*, *::before, *::after { box-sizing: border-box; }\n' +
      uiCss;
    shadow.appendChild(style);

    const mount = document.createElement('div');
    mount.style.width = '100%';
    mount.style.height = '100%';
    shadow.appendChild(mount);
    setPortalRoot(mount);

    return () => {
      setPortalRoot(null);
      shadow.innerHTML = '';
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="wap-backdrop wap-backdrop-right"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && Date.now() - mountedAtRef.current > 200) {
          onClose();
        }
      }}
    >
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 440,
          maxWidth: '96vw',
          height: '100vh',
          boxShadow: '-12px 0 40px rgba(0, 0, 0, 0.45)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--wap-surface)'
        }}
      >
        <div ref={hostRef} style={{ width: '100%', height: '100%' }} />
        {portalRoot &&
          createPortal(
            <DashboardApp
              mode="drawer"
              onClose={onClose}
              onOpenVault={onOpenVault}
              onOpenCallRecordings={onOpenCallRecordings}
            />,
            portalRoot
          )}
      </div>
    </div>
  );
}
