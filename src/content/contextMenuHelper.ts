const MENU_EXACT_ANCHORS = new Set([
  'responder',
  'reply',
  'copiar',
  'copy',
  'encaminhar',
  'forward'
]);

const MENU_KEYWORDS = [
  'responder',
  'reply',
  'copiar',
  'copy',
  'encaminhar',
  'forward',
  'favoritar',
  'star',
  'apagar',
  'delete',
  'reagir',
  'react',
  'fixar',
  'pin',
  'denunciar',
  'report'
];

function getTextWithoutSvg(el: HTMLElement): string {
  const parts: string[] = [];
  const doc = el.ownerDocument || document;
  const walker = doc.createTreeWalker(el, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const tag = (node as Element).tagName.toLowerCase();
        if (tag === 'svg' || tag === 'script' || tag === 'style') {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let cur: Node | null = walker.nextNode();
  while (cur) {
    if (cur.nodeValue) parts.push(cur.nodeValue);
    cur = walker.nextNode();
  }
  return parts.join(' ').toLowerCase();
}

export interface FoundMessageMenu {
  menuList: HTMLElement;
  refItem: HTMLElement;
}

/**
 * Finds WhatsApp Web's open message context menu using a TreeWalker over text nodes,
 * completely immune to <svg><title>ic-reply</title></svg> pollution and div/ul/li changes.
 */
export function findOpenMessageMenu(root: Document | HTMLElement = document): FoundMessageMenu | null {
  const doc = root instanceof Document ? root : root.ownerDocument || document;
  const body = root instanceof Document ? root.body : root;
  if (!body) return null;

  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const el = node as HTMLElement;
        const tag = el.tagName.toLowerCase();
        if (tag === 'svg' || tag === 'script' || tag === 'style') {
          return NodeFilter.FILTER_REJECT;
        }
        if (
          el.id === 'pane-side' ||
          el.id === 'wap-shadow-host' ||
          el.id === 'wap-ctx-translate-item' ||
          el.classList?.contains('copyable-text') ||
          el.getAttribute?.('data-testid') === 'msg-container'
        ) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_SKIP;
      }
      const txt = (node.nodeValue || '').trim().toLowerCase();
      if (!MENU_EXACT_ANCHORS.has(txt)) {
        return NodeFilter.FILTER_SKIP;
      }
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  let textNode: Node | null = walker.nextNode();
  while (textNode) {
    const startEl = textNode.parentElement;
    if (startEl) {
      const clickable = startEl.closest('li, [role="menuitem"], [role="button"], button') as HTMLElement | null;

      let cur: HTMLElement | null = clickable ?? startEl;
      while (cur && cur.parentElement && cur.parentElement !== body) {
        const parent: HTMLElement = cur.parentElement;
        if (parent.children.length >= 3 && !parent.closest('#side') && !parent.closest('.copyable-text')) {
          const cleanText = getTextWithoutSvg(parent);
          const matches = MENU_KEYWORDS.filter((kw) => cleanText.includes(kw)).length;
          if (matches >= 2) {
            return {
              menuList: parent,
              refItem: cur
            };
          }
        }
        cur = parent;
      }
    }
    textNode = walker.nextNode();
  }

  return null;
}

/**
 * Releases fixed inline pixel height on the menu wrapper so appended items are never clipped.
 */
export function ensureMenuNotClipped(menuList: HTMLElement): void {
  let cur: HTMLElement | null = menuList;
  for (let depth = 0; depth < 4 && cur && cur !== document.body; depth++) {
    const h = cur.style?.height;
    if (h && /^\d+(\.\d+)?px$/i.test(h.trim())) {
      cur.style.height = 'auto';
    }
    const maxH = cur.style?.maxHeight;
    if (maxH && /^\d+(\.\d+)?px$/i.test(maxH.trim())) {
      const val = Number.parseFloat(maxH);
      if (Number.isFinite(val) && val < 560) {
        cur.style.maxHeight = 'none';
      }
    }
    cur = cur.parentElement;
  }
}
