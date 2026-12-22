import { describe, expect, it } from 'vitest';
import {
  MAX_PERMISSIONS,
  PERMISSION_ID_RE,
  PLUGIN_PERMISSIONS,
  isKnownPermission,
  permissionStatus,
  resolveGrant,
  sanitizePermissionList,
  sanitizePermissionReasons,
  splitKnown,
  PERMISSION_REASON_MAX,
  MAX_NETWORK_HOSTS,
  NETWORK_HOST_RE,
  hostAllowed,
  intersectHosts,
  sanitizeNetworkHosts,
} from '../../src/editor/plugin-permissions.js';
import {
  MAX_NETWORK_HOSTS as MAIN_MAX_NETWORK_HOSTS,
  NETWORK_HOST_RE as MAIN_NETWORK_HOST_RE,
  intersectHosts as mainIntersectHosts,
  sanitizeNetworkHosts as mainSanitizeHosts,
} from '../../apps/desktop/src/plugin-net.js';
import {
  MAX_PERMISSIONS as MAIN_MAX_PERMISSIONS,
  PERMISSION_ID_RE as MAIN_PERMISSION_ID_RE,
  PLUGIN_API_VERSION as MAIN_PLUGIN_API_VERSION,
  sanitizePermissionList as mainSanitize,
  sanitizePermissionReasons as mainSanitizeReasons,
  PERMISSION_REASON_MAX as MAIN_PERMISSION_REASON_MAX,
} from '../../apps/desktop/src/plugin-manager.js';
import { PLUGIN_API_VERSION } from '../../src/editor/plugin-registry.js';

describe('sanitizePermissionList', () => {
  it('keeps well-formed ids, sorted and deduplicated', () => {
    expect(sanitizePermissionList(['ui.dialogs', 'files.data', 'ui.dialogs'])).toEqual([
      'files.data',
      'ui.dialogs',
    ]);
  });
  it('drops off-shape entries instead of rejecting the list', () => {
    expect(
      sanitizePermissionList(['ui.dialogs', 'UI.dialogs', 'nodots', 'a.', '.b', 'ui.dia-logs', 7, null, {}]),
    ).toEqual(['ui.dialogs']);
  });
  it('treats non-arrays as empty', () => {
    expect(sanitizePermissionList(undefined)).toEqual([]);
    expect(sanitizePermissionList('ui.dialogs')).toEqual([]);
    expect(sanitizePermissionList({ 0: 'ui.dialogs' })).toEqual([]);
  });
  it('caps the list length', () => {
    const many = Array.from({ length: 100 }, (_, i) => `ns.p${String.fromCharCode(97 + (i % 26))}x${'y'.repeat(i)}`);
    expect(sanitizePermissionList(many)).toHaveLength(MAX_PERMISSIONS);
  });
});

describe('main/renderer parity (main keeps copies; they must never drift)', () => {
  it('same apiVersion, id shape and list cap', () => {
    expect(MAIN_PLUGIN_API_VERSION).toBe(PLUGIN_API_VERSION);
    expect(MAIN_PERMISSION_ID_RE.source).toBe(PERMISSION_ID_RE.source);
    expect(MAIN_PERMISSION_ID_RE.flags).toBe(PERMISSION_ID_RE.flags);
    expect(MAIN_MAX_PERMISSIONS).toBe(MAX_PERMISSIONS);
  });
  it('same sanitizer output on every vector', () => {
    const vectors: unknown[] = [
      ['ui.dialogs', 'Bad', 'collab.shareCode', 'x.y.z', 'ui.dialogs', 3],
      Object.keys(PLUGIN_PERMISSIONS),
      ['UI.dialogs', 'nodots', 'a.', '.b', 'ui.dia-logs', 'a.b.', 'a..b', null, {}, ['ui.dialogs']],
      Array.from({ length: 80 }, (_, i) => `ns.p${'q'.repeat(i)}`),
      undefined,
      'ui.dialogs',
      { 0: 'ui.dialogs' },
    ];
    for (const v of vectors) expect(mainSanitize(v)).toEqual(sanitizePermissionList(v));
  });
  it('same reasons sanitizer on every vector', () => {
    expect(MAIN_PERMISSION_REASON_MAX).toBe(PERMISSION_REASON_MAX);
    const declared = ['collab.join', 'ui.dialogs'];
    const vectors: unknown[] = [
      { 'collab.join': 'So files can carry their link', 'ui.dialogs': '  two\n\tlines  ' },
      { 'collab.join': 'x'.repeat(500), 'files.data': 'not declared', 'ui.dialogs': 7 },
      { 'ui.dialogs': '\u0000\u001f' },
      ['collab.join'],
      null,
      'reason',
      Object.create({ 'collab.join': 'inherited' }),
    ];
    for (const v of vectors) expect(mainSanitizeReasons(v, declared)).toEqual(sanitizePermissionReasons(v, declared));
  });
});

describe('sanitizePermissionReasons', () => {
  it('keeps one plain line per DECLARED permission, capped', () => {
    expect(
      sanitizePermissionReasons(
        { 'collab.join': ' Join\n from   a file ', 'files.data': 'undeclared', 'ui.dialogs': '' },
        ['collab.join', 'ui.dialogs'],
      ),
    ).toEqual({ 'collab.join': 'Join from a file' });
    expect(sanitizePermissionReasons({ 'ui.dialogs': 'y'.repeat(999) }, ['ui.dialogs'])['ui.dialogs']).toHaveLength(
      PERMISSION_REASON_MAX,
    );
  });
  it('ignores arrays, non-objects and inherited keys', () => {
    expect(sanitizePermissionReasons(['ui.dialogs'], ['ui.dialogs'])).toEqual({});
    expect(sanitizePermissionReasons('x', ['ui.dialogs'])).toEqual({});
    expect(sanitizePermissionReasons(Object.create({ 'ui.dialogs': 'x' }), ['ui.dialogs'])).toEqual({});
  });
});

describe('catalog helpers', () => {
  it('knows ui.dialogs and nothing made up', () => {
    expect(isKnownPermission('ui.dialogs')).toBe(true);
    expect(isKnownPermission('made.up')).toBe(false);
    expect(isKnownPermission('toString')).toBe(false); // no prototype leaks
  });
  it('splitKnown separates supported from unsupported', () => {
    expect(splitKnown(['made.up', 'ui.dialogs'])).toEqual({ known: ['ui.dialogs'], unknown: ['made.up'] });
  });
});

describe('resolveGrant', () => {
  it('is consented ∩ declared ∩ known', () => {
    expect([...resolveGrant(['ui.dialogs', 'made.up'], ['ui.dialogs', 'made.up'])]).toEqual(['ui.dialogs']);
  });
  it('a definition cannot widen consent', () => {
    expect([...resolveGrant([], ['ui.dialogs'])]).toEqual([]);
  });
  it('consent cannot conjure an undeclared permission', () => {
    expect([...resolveGrant(['ui.dialogs'], [])]).toEqual([]);
  });
});

describe('permissionStatus', () => {
  const granted = new Set(['ui.dialogs']);
  it('reports granted / denied / unsupported / undeclared', () => {
    expect(permissionStatus('ui.dialogs', ['ui.dialogs'], granted)).toBe('granted');
    expect(permissionStatus('ui.dialogs', ['ui.dialogs'], new Set())).toBe('denied');
    expect(permissionStatus('made.up', ['made.up'], granted)).toBe('unsupported');
    expect(permissionStatus('ui.dialogs', [], granted)).toBe('undeclared');
  });
});

describe('networkHosts', () => {
  it('keeps exact hostnames and "*", lowercased, deduplicated, "*" first', () => {
    expect(sanitizeNetworkHosts([' API.Crossref.org ', 'api.crossref.org', '*', 'a.b.example', 'xn--p1ai.xn--p1ai'])).toEqual([
      '*',
      'a.b.example',
      'api.crossref.org',
      'xn--p1ai.xn--p1ai',
    ]);
  });
  it('drops IPs, localhost, schemes, paths, ports, wildcards-in-names and non-strings', () => {
    expect(
      sanitizeNetworkHosts([
        '10.0.0.1',
        'localhost',
        'https://a.com',
        'a.com/x',
        'a.com:443',
        '*.a.com',
        '-a.com',
        'a-.com',
        'a..com',
        'a.com.',
        'a.c',
        7,
        null,
      ]),
    ).toEqual([]);
    expect(sanitizeNetworkHosts('a.com')).toEqual([]);
  });
  it('caps the list', () => {
    expect(sanitizeNetworkHosts(Array.from({ length: 40 }, (_, i) => `h${i}.example`))).toHaveLength(MAX_NETWORK_HOSTS);
  });
  it('hostAllowed: exact match, or anything under "*"', () => {
    expect(hostAllowed(['api.crossref.org'], 'API.crossref.org')).toBe(true);
    expect(hostAllowed(['api.crossref.org'], 'x.api.crossref.org')).toBe(false);
    expect(hostAllowed(['*'], 'anything.example')).toBe(true);
    expect(hostAllowed([], 'a.com')).toBe(false);
  });
  it('main keeps an identical copy', () => {
    expect(MAIN_NETWORK_HOST_RE.source).toBe(NETWORK_HOST_RE.source);
    expect(MAIN_NETWORK_HOST_RE.flags).toBe(NETWORK_HOST_RE.flags);
    expect(MAIN_MAX_NETWORK_HOSTS).toBe(MAX_NETWORK_HOSTS);
    const vectors: unknown[] = [
      ['*', 'B.com', 'a.com', 'b.com', '10.1.1.1', 'localhost', 3],
      Array.from({ length: 30 }, (_, i) => `h${i}.example`),
      'a.com',
      null,
    ];
    for (const v of vectors) expect(mainSanitizeHosts(v)).toEqual(sanitizeNetworkHosts(v));
    const pairs: [string[], string[]][] = [
      [['*'], ['a.com']],
      [['a.com', 'b.com'], ['*']],
      [['a.com'], ['b.com']],
      [['*'], ['*']],
    ];
    for (const [a, b] of pairs) expect(mainIntersectHosts(a, b)).toEqual(intersectHosts(a, b));
  });
});

describe('permission groups', () => {
  it('every catalog permission is in exactly one group, except critical ones (in none)', async () => {
    const { PLUGIN_PERMISSIONS, PLUGIN_PERMISSION_GROUPS } = await import('../../src/editor/plugin-permissions.js');
    const seen = new Map<string, number>();
    for (const g of PLUGIN_PERMISSION_GROUPS) for (const m of g.members) seen.set(m, (seen.get(m) ?? 0) + 1);
    for (const [id, info] of Object.entries(PLUGIN_PERMISSIONS)) {
      expect(seen.get(id) ?? 0, id).toBe(info.sensitivity === 'critical' ? 0 : 1);
    }
    for (const m of seen.keys()) expect(Object.keys(PLUGIN_PERMISSIONS)).toContain(m);
    // Subset keys name real members, sorted.
    for (const g of PLUGIN_PERMISSION_GROUPS) {
      for (const key of Object.keys(g.subsets ?? {})) {
        const parts = key.split('+');
        expect([...parts].sort()).toEqual(parts);
        for (const p of parts) expect(g.members).toContain(p);
      }
    }
  });
});
