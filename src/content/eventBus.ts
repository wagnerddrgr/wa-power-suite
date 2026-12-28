export type OverlayEvent =
  | { type: 'open_ai' }
  | { type: 'open_new_chat' }
  | { type: 'open_quick_replies' }
  | { type: 'open_tasks' }
  | { type: 'open_save_contact' }
  | { type: 'open_chat_info' }
  | { type: 'open_vault' }
  | { type: 'open_call_recordings' }
  | { type: 'open_settings' }
  | { type: 'toast'; title: string; message?: string; tone?: 'info' | 'success' | 'error' };

type Listener = (ev: OverlayEvent) => void;
const listeners = new Set<Listener>();

export function emitOverlay(ev: OverlayEvent): void {
  for (const fn of listeners) fn(ev);
}

export function onOverlay(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function insertTextIntoComposer(text: string): boolean {
  const composer = document.querySelector('#main footer div[contenteditable="true"]') as HTMLElement | null;
  if (!composer) return false;
  composer.focus();

  const selection = window.getSelection();
  if (selection) {
    const range = document.createRange();
    range.selectNodeContents(composer);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  try {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    composer.dispatchEvent(
      new ClipboardEvent('paste', {
        bubbles: true,
        cancelable: true,
        clipboardData: dt
      })
    );
  } catch {
    // Fallback below
  }

  if (!(composer.textContent || '').includes(text)) {
    composer.focus();
    document.execCommand('insertText', false, text);
    composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
  }
  return true;
}

export function getComposerText(): string {
  const composer = document.querySelector('#main footer div[contenteditable="true"]') as HTMLElement | null;
  return (composer?.innerText || composer?.textContent || '').trim();
}
