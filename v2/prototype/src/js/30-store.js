/* Shop Pro · storage, session and undo.
   One workspace for one owner, kept in this browser. Every change is saved at once and can be undone. */
SP.store = (() => {
  const U = SP.util, E = SP.engine, S = SP.seed;
  const KEY = 'shoppro.v1', SESSION = 'shoppro.session', THEME = 'shoppro.theme';
  const ls = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };

  let state = null, book = null, version = 0, saveOk = true;
  const listeners = new Set();
  const undoStack = [];

  function validate(d) {
    if (!d || d.schema !== 1 || !Array.isArray(d.accounts) || !Array.isArray(d.people) || !Array.isArray(d.entries) || !d.business || !d.user) throw new Error('This is not a Shop Pro backup');
    for (const c of E.CORE) if (!d.accounts.some((a) => a.code === c.code)) throw new Error(`The backup is missing ${c.name}`);
    const test = E.makeBook(U.clone(d));
    test.state.entries = test.rebuild(test.state.entries); // throws if unbalanced
    return test.state;
  }
  function attach(s) { state = s; book = E.makeBook(state); version++; }
  function load() {
    const raw = ls.get(KEY);
    if (raw) { try { attach(validate(JSON.parse(raw))); return true; } catch (e) { console.warn('Saved books could not be read', e); } }
    return false;
  }
  function save() {
    saveOk = ls.set(KEY, JSON.stringify(state));
    version++;
    listeners.forEach((f) => f());
    return saveOk;
  }

  /** Run a change. On error nothing changes. Returns fn's result. */
  function change(label, fn) {
    const before = JSON.stringify(state);
    try {
      const out = fn(book, state);
      undoStack.push({ label, before }); if (undoStack.length > 30) undoStack.shift();
      save();
      return out;
    } catch (e) { attach(JSON.parse(before)); throw e; }
  }
  function undo() {
    const last = undoStack.pop(); if (!last) return null;
    attach(JSON.parse(last.before)); save(); return last.label;
  }

  // Pretend session for the prototype: one owner on this device.
  const session = {
    get() { try { return JSON.parse(ls.get(SESSION) || 'null'); } catch { return null; } },
    start(email) { ls.set(SESSION, JSON.stringify({ email, at: new Date().toISOString() })); },
    end() { ls.del(SESSION); },
  };

  function useSample() { attach(S.sampleState()); undoStack.length = 0; save(); }
  function useEmpty(info) { attach(S.emptyState(info)); undoStack.length = 0; save(); }
  function replace(data) { const s = validate(data); attach(s); undoStack.length = 0; save(); }
  function backup() { return JSON.stringify({ ...state, exportedAt: new Date().toISOString(), app: 'Shop Pro' }, null, 1); }

  addEventListener?.('storage', (e) => { if (e.key === KEY && e.newValue) { try { attach(validate(JSON.parse(e.newValue))); listeners.forEach((f) => f('external')); } catch {} } });

  return {
    get state() { return state; }, get book() { return book; }, get version() { return version; }, get saveOk() { return saveOk; },
    get canUndo() { return undoStack.length > 0; },
    load, save, change, undo, session, useSample, useEmpty, replace, backup, validate,
    on: (f) => (listeners.add(f), () => listeners.delete(f)),
    theme: { get: () => ls.get(THEME) || 'system', set: (t) => ls.set(THEME, t) },
  };
})();
