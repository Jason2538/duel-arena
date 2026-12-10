/**
 * DOM 헬퍼, 입력 포커스 가드, 토스트, 모바일 이미지 인식/드래그 방지 유틸
 */

export const qs = (sel, root = document) => root.querySelector(sel);
export const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === 'className') node.className = v;
    else if (k === 'textContent') node.textContent = v;
    else if (k === 'dataset') {
      for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = dv;
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else {
      node.setAttribute(k, String(v));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isEditableTarget(target) {
  if (!target || typeof target !== 'object') return false;
  const tag = String(target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (typeof target.closest === 'function') {
    const editable = target.closest('input, textarea, select, [contenteditable="true"]');
    if (editable) return true;
  }
  return false;
}

let toastContainer = null;
export function showToast(message, type = 'info', durationMs = 2600) {
  if (typeof document === 'undefined') return;
  if (!toastContainer) {
    toastContainer = qs('#toast-container');
    if (!toastContainer) {
      toastContainer = el('div', { id: 'toast-container', className: 'toast-container' });
      document.body.appendChild(toastContainer);
    }
  }
  const node = el('div', {
    className: `toast ${type === 'error' ? 'toast-error' : type === 'success' ? 'toast-success' : ''}`,
    textContent: message
  });
  toastContainer.appendChild(node);
  setTimeout(() => {
    node.style.opacity = '0';
    node.style.transition = 'opacity 180ms ease';
    setTimeout(() => node.remove(), 200);
  }, durationMs);
}

export function installAntiDragGuards() {
  if (typeof document === 'undefined') return;
  const isProtected = (target) => {
    if (!target || typeof target.closest !== 'function') return false;
    return Boolean(target.closest('canvas, img, button, .game-card, .icon-tile, .showcase-img, .game-stage'));
  };

  document.addEventListener('dragstart', (e) => {
    if (isProtected(e.target)) {
      e.preventDefault();
    }
  });

  document.addEventListener('contextmenu', (e) => {
    if (isProtected(e.target) && !isEditableTarget(e.target)) {
      e.preventDefault();
    }
  });

  const lockImages = () => {
    qsa('img').forEach((img) => {
      img.draggable = false;
    });
  };
  lockImages();
  if (typeof MutationObserver !== 'undefined') {
    const obs = new MutationObserver(lockImages);
    obs.observe(document.body, { childList: true, subtree: true });
  }
}
