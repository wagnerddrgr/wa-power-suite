import { describe, expect, it } from 'vitest';
import { ensureMenuNotClipped, findOpenMessageMenu } from '../src/content/contextMenuHelper';

describe('contextMenuHelper', () => {
  it('finds modern div-based WhatsApp context menu even when SVG <title> pollutes textContent', () => {
    document.body.innerHTML = `
      <div id="pane-side"><div class="copyable-text">Responder</div></div>
      <div id="main">
        <div data-testid="msg-container"><div class="copyable-text"><span>Responder</span></div></div>
      </div>
      <div id="menu-wrapper" style="height: 360px; max-height: 360px;">
        <div class="menu-list">
          <div role="button" class="item-reply">
            <svg><title>ic-reply</title><path d="M0 0"/></svg>
            <span>Responder</span>
          </div>
          <div role="button" class="item-copy">
            <svg><title>ic-copy</title><path d="M0 0"/></svg>
            <span>Copiar</span>
          </div>
          <div role="button" class="item-delete">
            <svg><title>ic-delete</title><path d="M0 0"/></svg>
            <span>Apagar</span>
          </div>
        </div>
      </div>
    `;

    const found = findOpenMessageMenu(document);
    expect(found).not.toBeNull();
    expect(found!.menuList.className).toBe('menu-list');
    expect(found!.refItem.className).toBe('item-reply');

    ensureMenuNotClipped(found!.menuList);
    const wrapper = document.getElementById('menu-wrapper')!;
    expect(wrapper.style.height).toBe('auto');
    expect(wrapper.style.maxHeight).toBe('none');
  });

  it('ignores text inside chat messages when no context menu is open', () => {
    document.body.innerHTML = `
      <div id="main">
        <div data-testid="msg-container">
          <div class="copyable-text">Responder Copiar Apagar</div>
        </div>
      </div>
    `;
    expect(findOpenMessageMenu(document)).toBeNull();
  });

  it('also supports ul/li menus', () => {
    document.body.innerHTML = `
      <ul>
        <li role="menuitem"><span>Forward</span></li>
        <li role="menuitem"><span>Copy</span></li>
        <li role="menuitem"><span>Delete</span></li>
      </ul>
    `;
    const found = findOpenMessageMenu(document);
    expect(found).not.toBeNull();
    expect(found!.menuList.tagName).toBe('UL');
    expect(found!.refItem.tagName).toBe('LI');
  });
});
