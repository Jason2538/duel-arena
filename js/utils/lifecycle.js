/**
 * 타이머, 애니메이션 프레임, 이벤트 리스너 100% 추적 및 정리 매니저
 */

export class TrackedLifecycle {
  constructor() {
    this.intervals = new Set();
    this.timeouts = new Set();
    this.rafs = new Set();
    this.listeners = [];
    this.disposed = false;
  }

  setInterval(fn, ms) {
    if (this.disposed) return null;
    const id = globalThis.setInterval(fn, ms);
    this.intervals.add(id);
    return id;
  }

  clearInterval(id) {
    if (id != null) {
      globalThis.clearInterval(id);
      this.intervals.delete(id);
    }
  }

  setTimeout(fn, ms) {
    if (this.disposed) return null;
    const id = globalThis.setTimeout(() => {
      this.timeouts.delete(id);
      if (!this.disposed) fn();
    }, ms);
    this.timeouts.add(id);
    return id;
  }

  clearTimeout(id) {
    if (id != null) {
      globalThis.clearTimeout(id);
      this.timeouts.delete(id);
    }
  }

  raf(fn) {
    if (this.disposed) return null;
    const req = globalThis.requestAnimationFrame || ((cb) => globalThis.setTimeout(() => cb(Date.now()), 16));
    const id = req((ts) => {
      this.rafs.delete(id);
      if (!this.disposed) fn(ts);
    });
    this.rafs.add(id);
    return id;
  }

  cancelRaf(id) {
    if (id != null) {
      const cancel = globalThis.cancelAnimationFrame || globalThis.clearTimeout;
      cancel(id);
      this.rafs.delete(id);
    }
  }

  on(target, event, handler, options) {
    if (this.disposed || !target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(event, handler, options);
    this.listeners.push({ target, event, handler, options });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const id of this.intervals) globalThis.clearInterval(id);
    for (const id of this.timeouts) globalThis.clearTimeout(id);
    const cancel = globalThis.cancelAnimationFrame || globalThis.clearTimeout;
    for (const id of this.rafs) cancel(id);
    for (const item of this.listeners) {
      if (item.target && typeof item.target.removeEventListener === 'function') {
        item.target.removeEventListener(item.event, item.handler, item.options);
      }
    }
    this.intervals.clear();
    this.timeouts.clear();
    this.rafs.clear();
    this.listeners = [];
  }
}
