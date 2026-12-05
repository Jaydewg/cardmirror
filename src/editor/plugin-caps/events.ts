/**
 * `doc.events` → `api.events`: debounced doc-change / selection / focus
 * notifications.
 *
 * Host side is three `notify*` calls from the editors' dispatch paths
 * (index.ts single-doc, multi-pane-shell per pane, setActiveView). Each
 * is a no-op unless some granted plugin is listening, so the editor
 * pays nothing when no plugin uses events.
 */
import { notePluginActivation } from '../plugin-permission-requests.js';
import { pluginHasPermission } from '../plugin-registry.js';
import { createPluginHookRegistry, type PluginHookRegistry } from './hook-registry.js';
import type { CapabilityContext } from './context.js';

export interface PluginDocChangeEvent {
  docUid: string;
  /** True when every change in this batch came from a co-editing
   *  partner (none typed here). */
  fromCollaborator: boolean;
}
export interface PluginSelectionEvent {
  docUid: string;
}
export interface PluginFocusEvent {
  /** The newly focused doc, or null (e.g. the home screen). */
  docUid: string | null;
}
/** `onDocOpen` / `onDocClose`. */
export interface PluginDocLifecycleEvent {
  docUid: string;
}

/** `doc.events` permission. Each `on*` returns an unsubscribe. */
export interface PluginEventsApi {
  /** A doc's content changed (debounced ~250 ms per doc). */
  onDocChange(cb: (e: PluginDocChangeEvent) => void): () => void;
  /** The selection moved in a doc (debounced ~150 ms per doc). */
  onSelectionChange(cb: (e: PluginSelectionEvent) => void): () => void;
  /** A different doc took focus. */
  onFocusChange(cb: (e: PluginFocusEvent) => void): () => void;
  /** A doc opened in this window (new, from a file, recovered, or a
   *  co-editing session) — and, once, for every doc already open when
   *  you register. Not debounced. */
  onDocOpen(cb: (e: PluginDocLifecycleEvent) => void): () => void;
  /** A doc in this window closed (or its window replaced it with
   *  another, in single-document mode); its `docUid` means nothing from
   *  now on. Not fired when the window or app itself quits. */
  onDocClose(cb: (e: PluginDocLifecycleEvent) => void): () => void;
}

const PERMISSION = 'doc.events';
export const DOC_CHANGE_DEBOUNCE_MS = 250;
export const SELECTION_DEBOUNCE_MS = 150;

const changeHooks = createPluginHookRegistry<(e: PluginDocChangeEvent) => void>(PERMISSION);
const selectionHooks = createPluginHookRegistry<(e: PluginSelectionEvent) => void>(PERMISSION);
const focusHooks = createPluginHookRegistry<(e: PluginFocusEvent) => void>(PERMISSION);
const openHooks = createPluginHookRegistry<(e: PluginDocLifecycleEvent) => void>(PERMISSION);
const closeHooks = createPluginHookRegistry<(e: PluginDocLifecycleEvent) => void>(PERMISSION);
/** The docs open in this window, as last reported by the host. */
let openDocs = new Set<string>();

const pendingChange = new Map<string, { timer: ReturnType<typeof setTimeout>; allRemote: boolean }>();
const pendingSelection = new Map<string, ReturnType<typeof setTimeout>>();
let lastFocus: string | null | undefined;

// ── Host side ─────────────────────────────────────────────────────────

/** A transaction changed doc `uid`'s content. */
export function notifyPluginDocChanged(uid: string, fromCollaborator: boolean): void {
  if (!changeHooks.any()) return;
  const prev = pendingChange.get(uid);
  if (prev) clearTimeout(prev.timer);
  const allRemote = (prev?.allRemote ?? true) && fromCollaborator;
  const timer = setTimeout(() => {
    pendingChange.delete(uid);
    changeHooks.each((_id, cb) => cb({ docUid: uid, fromCollaborator: allRemote }), 'onDocChange');
  }, DOC_CHANGE_DEBOUNCE_MS);
  pendingChange.set(uid, { timer, allRemote });
}

/** The selection moved in doc `uid`. */
export function notifyPluginSelectionChanged(uid: string): void {
  if (!selectionHooks.any()) return;
  const prev = pendingSelection.get(uid);
  if (prev) clearTimeout(prev);
  pendingSelection.set(
    uid,
    setTimeout(() => {
      pendingSelection.delete(uid);
      selectionHooks.each((_id, cb) => cb({ docUid: uid }), 'onSelectionChange');
    }, SELECTION_DEBOUNCE_MS),
  );
}

/** The focused doc may have changed. `focusedUid` is read AFTER the
 *  current task (a doc mount assigns its session uid after the view
 *  swap), and the event fires only when the uid really differs from the
 *  last one reported — so this is safe to call liberally. */
export function notifyPluginFocusChanged(focusedUid: () => string | null): void {
  queueMicrotask(() => {
    const uid = focusedUid();
    if (uid === lastFocus) return;
    lastFocus = uid;
    focusHooks.each((id, cb) => {
      notePluginActivation(id, 'event');
      cb({ docUid: uid });
    }, 'onFocusChange');
  });
}

/** The set of docs open in this window may have changed (the host calls
 *  this from the doc registry's subscription). Fires `onDocClose` for
 *  every uid that left the set, then `onDocOpen` for every one that
 *  joined it. Always tracks the set, so a hook registered later can be
 *  told about the docs already open. */
export function syncPluginOpenDocs(uids: Iterable<string>): void {
  const next = new Set(uids);
  const closed = [...openDocs].filter((u) => !next.has(u));
  const opened = [...next].filter((u) => !openDocs.has(u));
  openDocs = next;
  for (const uid of closed) {
    // A closed doc's debounced change / selection events never fire.
    const change = pendingChange.get(uid);
    if (change) clearTimeout(change.timer);
    pendingChange.delete(uid);
    const selection = pendingSelection.get(uid);
    if (selection) clearTimeout(selection);
    pendingSelection.delete(uid);
    closeHooks.each((_id, cb) => cb({ docUid: uid }), 'onDocClose');
  }
  for (const uid of opened) {
    openHooks.each((id, cb) => {
      notePluginActivation(id, 'event');
      cb({ docUid: uid });
    }, 'onDocOpen');
  }
}

// ── Plugin side ───────────────────────────────────────────────────────

export function buildEventsApi(ctx: CapabilityContext): PluginEventsApi | undefined {
  if (!ctx.granted.has(PERMISSION)) return undefined;
  const { pluginId } = ctx;
  const on =
    <E>(reg: PluginHookRegistry<(e: E) => void>, name: string) =>
    (cb: (e: E) => void): (() => void) => {
      if (typeof cb !== 'function') throw new Error(`events.${name} needs a function`);
      return reg.add(pluginId, cb);
    };
  return Object.freeze({
    onDocChange: on(changeHooks, 'onDocChange'),
    onSelectionChange: on(selectionHooks, 'onSelectionChange'),
    onFocusChange: on(focusHooks, 'onFocusChange'),
    onDocOpen: (cb: (e: PluginDocLifecycleEvent) => void): (() => void) => {
      const off = on(openHooks, 'onDocOpen')(cb);
      // Replay the docs already open — after the current task, so the
      // plugin's `activate` finishes first; only while still subscribed.
      const already = [...openDocs];
      let live = true;
      queueMicrotask(() => {
        for (const uid of already) {
          if (!live || !openDocs.has(uid) || !pluginHasPermission(pluginId, PERMISSION)) return;
          try {
            cb({ docUid: uid });
          } catch (err) {
            console.error(`[plugins] ${pluginId} onDocOpen failed:`, err);
          }
        }
      });
      return () => {
        live = false;
        off();
      };
    },
    onDocClose: on(closeHooks, 'onDocClose'),
  });
}

export function resetPluginEventsForTests(): void {
  for (const p of pendingChange.values()) clearTimeout(p.timer);
  for (const t of pendingSelection.values()) clearTimeout(t);
  pendingChange.clear();
  pendingSelection.clear();
  changeHooks.clear();
  selectionHooks.clear();
  focusHooks.clear();
  openHooks.clear();
  closeHooks.clear();
  openDocs = new Set();
  lastFocus = undefined;
}
