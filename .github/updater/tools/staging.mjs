import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { decodeCatalog, encodeCatalog, sha256 } from './catalog.mjs';
import { download } from './net.mjs';

const host = 'raw.githubusercontent.com';
const github = 'https://github.com/Idk-how-to-code010/tachimanga-staging';
const raw = github.replace('github.com', host) + '/';
const staging = '907754318953c094cfe33a443cabab38f426bc217d2b1c06d351e04fa16de84b';
const upstream = '9add655a78e96c4ec7a53ef89dccb557cb5d767489fac5e785d671a5a75d4da2';
const prefix = 'eu.kanade.tachiyomi.extension.ar.';
const originalAssets = '00ffd2a187f8f6c7a2aa781f370921b77dd5952d';
const trialAssets = 'e723c46d4cd6320b1cd66e54f52f60927299bb0e';
const trialSlug = 'curatedmangatimetest';
const asqSlug = 'curatedmanga3asq';
const approved = [
  ['MangaTime', 'mangatime', '215553151312092548', 'mangatime.org', '1.6.3', upstream],
  ['Kadr', 'curatedkadr', '6475065225582943510', 'kadrhub.com', '1.6.2', staging],
  ['Zenitho', 'curatedzenitho', '2018629142717924138', 'zenitho.net', '1.6.2', staging],
  ['MangaTime Test', trialSlug, '7052559086780159527', 'mangatime.org', '1.6.1', staging],
  ['Manga3asq', asqSlug, '7247657348591672872', '3asq.online', '1.6.1', staging],
];
const plans = [
  ['mangatime', 'MangaTime Staging', 'MT', upstream],
  ['custom', 'Arabic Sources', 'AR', staging],
];
const kinds = { jar: 'jar', apk: 'apk', icon: 'png' };

function file(pkg, kind) {
  const id = pkg.packageName.slice(prefix.length);
  return 'assets/tachiyomi-ar.' + id + '-v' + pkg.versionName + '.' + kinds[kind];
}
export function releaseCode(version) {
  const parts = /^1\.6\.([1-9]\d{0,2})$/.exec(version);
  assert(parts, 'Unsupported extension version ' + version);
  return String(106000 + Number(parts[1]));
}

export function makeIndexes(commit, pins = {}) {
  assert.match(commit, /^[a-f0-9]{40}$/);
  return plans.map(([folder, name, badgeLabel, signingKey]) => {
    const extensions = approved.filter(row => row[5] === signingKey).map(([name, slug, id, domain, versionName]) => {
      const pin = signingKey === staging ? pins[prefix + slug] : undefined;
      if (pin) {
        assert.match(pin.commit, /^[a-f0-9]{40}$/);
        assert(Number(releaseCode(pin.versionName)) >= Number(releaseCode(versionName)), 'Version below baseline');
        versionName = pin.versionName;
      }
      const pkg = {
        name, packageName: prefix + slug, extensionLib: '1.6', versionName,
        versionCode: releaseCode(versionName),
        contentWarning: signingKey === upstream || [trialSlug, asqSlug].includes(slug) ? 'CONTENT_WARNING_SAFE' : 'CONTENT_WARNING_MIXED',
        sources: [{ name, id, homeUrl: 'https://' + domain, language: 'ar' }],
      };
      // Only packages with a version bump point at the new asset commit.
      const revision = pin?.commit ?? (signingKey === upstream ? originalAssets
        : [trialSlug, asqSlug].includes(slug) ? trialAssets : commit);
      pkg.resources = Object.fromEntries(Object.keys(kinds).map(k => [k + 'Url', raw + revision + '/' + file(pkg, k)]));
      return pkg;
    });
    const index = { name, badgeLabel, signingKey, contact: { website: github }, extensionList: { extensions } };
    const path = folder + '/index.pb';
    const bytes = encodeCatalog(index);
    // Preserve the original Windows gzip OS byte on Linux so the same feed always has the same SHA-256.
    bytes[9] = 10;
    return { path, url: raw + 'main/' + path, index, bytes };
  });
}

export function checkIndex(bytes, expected) {
  const decoded = decodeCatalog(bytes);
  assert.deepEqual(decoded, expected.index);
  assert.equal(sha256(bytes), sha256(expected.bytes), 'Index bytes changed');
  return decoded;
}

export async function publicBytes(url, expected) {
  const { bytes, url: resolved } = await download(url, { hosts: [host], limit: expected.length, timeout: 20000 });
  assert.equal(resolved, url);
  assert.equal(sha256(bytes), sha256(expected), 'Public file differs from local release at ' + url);
  console.log('Verified', url, bytes.length);
  return bytes;
}

export async function checkProtobuf(protoc, bytes, decoded) {
  if (!isAbsolute(protoc)) throw new Error('Pass the absolute path to a trusted protoc executable');
  const cwd = fileURLToPath(new URL('../contract/', import.meta.url));
  const schema = await readFile(join(cwd, 'index.proto'), 'utf8');
  if (sha256(schema.replaceAll('\r\n', '\n')) !== 'd4b5957761c4ccf1f4bf72035a4cb3744200be53790268355e0438d0dc4d3915') {
    throw new Error('Schema pin changed');
  }
  const text = execFileSync(protoc, ['--decode=Index', '--proto_path=.', 'index.proto'], {
    cwd, input: gunzipSync(bytes, { maxOutputLength: 32 * 1024 * 1024 }),
    timeout: 30000, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8', windowsHide: true,
  });
  const packages = decoded.extensionList.extensions;
  const fields = {
    signingKey: [decoded.signingKey], packageName: packages.map(p => p.packageName),
    jarUrl: packages.map(p => p.resources.jarUrl), versionCode: packages.map(p => p.versionCode),
    id: packages.flatMap(p => p.sources.map(s => s.id)),
  };
  for (const [field, expected] of Object.entries(fields)) {
    const prefix = field + ': ';
    const actual = text.split(/\r?\n/).map(line => line.trim()).filter(line => line.startsWith(prefix))
      .map(line => line.slice(prefix.length).replace(/^"|"$/g, ''));
    if (JSON.stringify(expected) !== JSON.stringify(actual)) throw new Error('Independent protobuf disagreement on ' + field);
  }
}


export const readers = ['Kadr', 'Zenitho', 'MangaTimeTest', 'Manga3asq'];
export function checkResults(log, blocked = new Set()) {
  const lines = log.split(/\r?\n/);
  for (const reader of readers) {
    const samples = lines.filter(line => line.startsWith(reader + ' live: ') && line.includes('first image HTTP '));
    const count = reader === 'Kadr' || reader === 'MangaTimeTest' ? 2 : 1;
    assert(lines.some(line => line.startsWith(reader + ' fixture OK:')), 'Missing decimal check for ' + reader);
    assert(lines.some(line => line.startsWith(reader + ' repeated-image sample:')), 'Missing duplicate check for ' + reader);
    // Keep the regression checks mandatory even when a previously released reader is blocked.
    if (blocked.has(reader)) continue;
    assert(samples.length === count && !lines.some(l => l.startsWith(reader + ' live:') && l.includes('untested')),
      'Incomplete live samples for ' + reader);
    if (reader !== 'MangaTimeTest') {
      assert.equal(lines.filter(l => l.startsWith(reader + ' live HTML replay:')).length, count, 'Missing HTML replay for ' + reader);
    }
  }
}

export async function retryPublic(fn) {
  for (const wait of [0, 4000, 12000, 30000]) {
    await new Promise(resolve => setTimeout(resolve, wait));
    try { return await fn(); } catch (err) {
      if (wait === 30000 || err.status === 429 || err.status === 403) throw err;
    }
  }
}
