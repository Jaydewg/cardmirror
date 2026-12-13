/**
 * The owning side of a plugin's cross-window `api.doc` call.
 *
 * Every window runs its own copy of each plugin, and `api.doc.insert` /
 * `jumpTo` can name a doc open in ANOTHER window (`doc.list()` lists
 * them all; the speech doc usually lives elsewhere in the classic
 * one-window-per-doc layout). The calling window asks main
 * (`host:plugin-doc-op`), main forwards to the window that owns the doc,
 * and this handler runs the call there, against the doc as that window
 * sees it, and answers with the same result shape the local call has.
 *
 * The owning window re-checks the plugin's permission itself: a grant is
 * app-wide, but a request is only as trustworthy as this window's view of
 * it.
 */
import type { EditorView } from 'prosemirror-view';
import type { PluginEditResult, PluginInsertRequest } from './plugin-caps/doc-edit.js';
import type { JumpResult } from './plugin-api.js';

export interface PluginDocRelayBridge {
  onPluginDocOpRequest(
    handler: (req: { requestId: string; op: string; pluginId: string; uid: string; payload: unknown }) => void,
  ): () => void;
  sendPluginDocOpResult(msg: { requestId: string; result: unknown }): void;
}

export interface PluginDocRelayDeps {
  hasPermission(pluginId: string, permission: string): boolean;
  viewForUid(uid: string): EditorView | null;
  insert(view: EditorView, uid: string, req: PluginInsertRequest, pluginId: string): Promise<PluginEditResult>;
  /** Raise the doc in its pane, then put the cursor on the heading. */
  jump(view: EditorView, uid: string, headingId: string, part: 'heading' | 'cite'): boolean;
}

/** Run one relayed call. Exported for tests. */
export async function runRelayedDocOp(
  deps: PluginDocRelayDeps,
  req: { op: string; pluginId: string; uid: string; payload: unknown },
): Promise<PluginEditResult | JumpResult> {
  const payload = (req.payload && typeof req.payload === 'object' ? req.payload : {}) as Record<string, unknown>;
  if (req.op === 'insert') {
    if (!deps.hasPermission(req.pluginId, 'doc.edit')) return { ok: false, error: 'no-doc' };
    const view = deps.viewForUid(req.uid);
    if (!view) return { ok: false, error: 'no-doc' };
    return deps.insert(view, req.uid, payload as unknown as PluginInsertRequest, req.pluginId);
  }
  if (req.op === 'jumpTo') {
    if (!deps.hasPermission(req.pluginId, 'doc.read')) return { ok: false, error: 'doc-not-open' };
    const headingId = payload['headingId'];
    if (typeof headingId !== 'string' || !headingId) return { ok: false, error: 'bad-request' };
    const view = deps.viewForUid(req.uid);
    if (!view) return { ok: false, error: 'doc-not-open' };
    const part = payload['part'] === 'cite' ? 'cite' : 'heading';
    return deps.jump(view, req.uid, headingId, part) ? { ok: true } : { ok: false, error: 'not-found' };
  }
  return { ok: false, error: 'bad-request' };
}

/** Answer relayed calls in this window. Returns the unsubscribe. */
export function installPluginDocRelay(bridge: PluginDocRelayBridge, deps: PluginDocRelayDeps): () => void {
  return bridge.onPluginDocOpRequest((req) => {
    void runRelayedDocOp(deps, req)
      .catch((): PluginEditResult => ({ ok: false, error: 'bad-request' }))
      .then((result) => bridge.sendPluginDocOpResult({ requestId: req.requestId, result }));
  });
}
