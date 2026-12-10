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

  /** 다음 화면 프레임에 실행. 탭이 가려져 프레임이 멈춰도 1초에 한 번은 실행되어 게임이 서 있지 않는다. */
  raf(fn) {
    if (this.disposed) return null;
    const req = globalThis.requestAnimationFrame || ((cb) => globalThis.setTimeout(() => cb(Date.now()), 16));
    const item = { id: null, backup: null };
    const run = (ts) => {
      if (!this.rafs.has(item)) return;
      this.cancelRaf(item);
      if (!this.disposed) fn(ts);
    };
    this.rafs.add(item);
    item.id = req(run);
    item.backup = globalThis.setTimeout(() => run(globalThis.performance ? performance.now() : Date.now()), 1000);
    return item;
  }

  cancelRaf(item) {
    if (!item || !this.rafs.has(item)) return;
    this.rafs.delete(item);
    const cancel = globalThis.cancelAnimationFrame || globalThis.clearTimeout;
    cancel(item.id);
    globalThis.clearTimeout(item.backup);
  }

  on(target, event, handler, options) {
    if (this.disposed || !target || typeof target.addEventListener !== 'function') return;
    // 다시 그리면서 화면에서 사라진 버튼의 기록은 버린다. (오래 하면 느려지는 것 방지)
    if (this.listeners.length >= 400) {
      this.listeners = this.listeners.filter((l) => l.target.isConnected !== false);
    }
    target.addEventListener(event, handler, options);
    this.listeners.push({ target, event, handler, options });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const id of this.intervals) globalThis.clearInterval(id);
    for (const id of this.timeouts) globalThis.clearTimeout(id);
    for (const item of [...this.rafs]) this.cancelRaf(item);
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
