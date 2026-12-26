// Promises of the README, checked on the built extension. Run "npm run build" first.
// A change here must be a decision, not an accident.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const root = join(import.meta.dirname, '..');
const dist = join(root, 'dist', 'extension');
const read = (f: string): string => readFileSync(join(dist, f), 'utf8');
const files = readdirSync(dist);
const manifest = JSON.parse(read('manifest.json'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

test('permissions are exactly the documented ones', () => {
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'clipboardRead', 'clipboardWrite', 'offscreen', 'scripting', 'storage']);
  assert.deepEqual(manifest.optional_host_permissions, ['https://*/*']);
  for (const key of ['host_permissions', 'content_scripts', 'externally_connectable', 'optional_permissions', 'update_url']) assert.equal(manifest[key], undefined, key);
});
test('pages cannot load or send anything', () => {
  const csp: string = manifest.content_security_policy.extension_pages;
  for (const rule of ["default-src 'none'", "script-src 'self'", "connect-src 'none'", "form-action 'none'", "base-uri 'none'"]) assert.ok(csp.includes(rule), rule);
  assert.ok(!/unsafe|https?:|\*/.test(csp));
});
test('only popup.html is visible to web pages', () => {
  assert.deepEqual(manifest.web_accessible_resources.flatMap((r: { resources: string[] }) => r.resources), ['popup.html']);
});
test('no network, no dynamic code, no HTML from strings', () => {
  const banned = /\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|RTCPeerConnection|importScripts|\beval\s*\(|new Function|\.innerHTML|\.outerHTML|insertAdjacentHTML|document\.write|storage\.sync/;
  for (const f of files.filter(x => x.endsWith('.js'))) assert.equal(banned.exec(read(f))?.[0], undefined, f);
  for (const f of files.filter(x => x.endsWith('.html') || x.endsWith('.css'))) {
    assert.ok(!/https?:\/\/|url\(|@import|\son\w+=|<script(?! src="\w+\.js")/.test(read(f)), f);
  }
});
test('nothing is logged', () => {
  for (const f of files.filter(x => x.endsWith('.js'))) assert.ok(!/\bconsole\.\w+\(/.test(read(f)), f);
});
test('no third-party code is shipped', () => assert.equal(pkg.dependencies, undefined));
test('version and license are included', () => {
  assert.equal(manifest.version, pkg.version);
  assert.match(read('LICENSE'), /MIT License/);
  assert.match(read('LICENSE'), /Copyright/);
});
