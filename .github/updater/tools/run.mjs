// Only trusted main-branch code runs. The signed-build branch is read as eight byte strings.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, delimiter } from 'node:path';
import { decodeCatalog, sha256 } from './catalog.mjs';
import { checkedVersion, currentFeed, prepare, publish, raw, repository } from './daily-feed.mjs';
import { checkIndex, checkProtobuf, checkResults, publicBytes, readers, retryPublic } from './staging.mjs';

const ci = join(import.meta.dirname, '..');
const root = join(ci, '..', '..');
const env = process.env;
const state = join(env.RUNNER_TEMP, 'arabic-checks');
const queue = 'refs/heads/codex/signed-updates';
const branch = 'refs/heads/main';
const limit = 8 * 1024 * 1024;
const mode = process.argv[2];
const writing = mode === 'publish';
const run = (exe, args, options = {}) => execFileSync(exe, args, {
  cwd: root, encoding: 'utf8', windowsHide: true, timeout: 90000, maxBuffer: limit,
  stdio: ['ignore', 'pipe', 'pipe'], ...options,
});
const git = (...args) => run('git', args).trim();
const summary = async text => {
  console.log(text);
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, text + '\n\n');
};
const check = async feed => checkProtobuf(env.PROTOC, feed.bytes, checkIndex(feed.bytes, feed));

async function loadFeed() {
  const bytes = await readFile(join(root, 'custom/index.pb'));
  const index = decodeCatalog(bytes, 4);
  const pins = {};
  for (const pkg of index.extensionList.extensions) {
    assert(pkg.resources.jarUrl.startsWith(raw));
    const commit = pkg.resources.jarUrl.slice(raw.length).split('/')[0];
    assert.match(commit, /^[a-f0-9]{40}$/);
    pins[pkg.packageName] = { commit, versionName: pkg.versionName };
  }
  const sums = { 'custom/index.pb': sha256(bytes) };
  const inventory = await readFile(join(root, 'SHA256SUMS'), 'utf8');
  for (const line of inventory.trimEnd().split(/\r?\n/)) {
    const row = /^([a-f0-9]{64})  (LICENSE-MangaTime|assets\/[a-z0-9.-]+\.(?:jar|apk|png))$/.exec(line);
    assert(row && !Object.hasOwn(sums, row[2]), 'Invalid checksum list');
    assert.equal(sha256(await readFile(join(root, row[2]))), row[1], 'Asset mismatch at ' + row[2]);
    sums[row[2]] = row[1];
  }
  const release = { assetCommit: Object.values(pins)[0].commit, daily: { pins }, checksums: sums,
    feeds: [{ url: raw + 'main/custom/index.pb', certificateSha256: index.signingKey, packages: index.extensionList.extensions }] };
  const feed = currentFeed(release);
  await check(feed);
  await publicBytes(feed.url, bytes);
  for (const pkg of index.extensionList.extensions) {
    for (const url of Object.values(pkg.resources)) {
      const path = url.slice(raw.length + 41);
      assert(sums[path], 'Missing release hash');
      await publicBytes(url, await readFile(join(root, path)));
    }
  }
  return { release, feed };
}

function resolveQueue() {
  const remote = git('ls-remote', 'origin', queue).split(/\s/)[0];
  if (!remote) return 'current';
  assert.match(remote, /^[a-f0-9]{40}$/);
  git('fetch', '--no-tags', '--depth=1', 'origin', queue);
  assert.equal(git('rev-parse', 'FETCH_HEAD'), remote);
  const names = git('ls-tree', '-r', '--name-only', remote).split('\n').sort();
  assert.deepEqual(names, readers.flatMap(name => ['jar', 'apk'].map(ext => name.toLowerCase() + '.' + ext)).sort());
  return remote;
}

async function verifyPair(pkg, signer, source, files) {
  const slug = pkg.packageName.split('.').at(-1).slice('curated'.length);
  const base = join(state, slug);
  for (const ext of ['jar', 'apk']) {
    if (source !== 'current') {
      const spec = source + ':' + slug + '.' + ext;
      assert(Number(git('cat-file', '-s', spec)) <= limit);
      files[ext] = run('git', ['cat-file', 'blob', spec], { encoding: null });
    }
    await writeFile(base + '.' + ext, files[ext]);
  }
  const [pin, encoded] = run('java', ['-cp', state, 'VerifyJar', base + '.jar', signer, '--android']).trim().split(/\r?\n/);
  assert.equal(pin, signer);
  const apk = run('java', ['-cp', state + delimiter + env.APK_SIGNER, 'VerifyApk', base + '.apk', signer]);
  assert.equal(apk.trim(), signer);
  const badging = run(env.AAPT, ['dump', 'badging', base + '.apk']);
  const versionName = checkedVersion(pkg, Buffer.from(encoded, 'base64').toString('utf8'), badging);
  await summary(pkg.name + ' ' + versionName + ' verified');
  return { files, versionName };
}

async function chapterChecks(feed, candidates) {
  const pin = feed.index.signingKey;
  const blocked = new Set();
  assert(!writing);
  const classpath = (await readFile(join(ci, 'build/host.path'), 'utf8')).trim();
  const failed = [];
  const logs = [];
  for (const name of readers) {
    try {
      const log = run('java', ['-DstagingPin=' + pin, '-cp',
        join(state, name.toLowerCase() + '.jar') + delimiter + classpath,
        'curated.staging.ChapterChecksKt', name, 'live'], { timeout: 165000 });
      logs.push(log);
      for (const line of log.split(/\r?\n/)) {
        if (/^(Kadr|Zenitho|MangaTimeTest|Manga3asq) live: [0-9.]+, [0-9]+ pages, first image HTTP 2\d\d$/.test(line)) {
          await summary(line);
        }
      }
    } catch (err) {
      const error = String(err.stderr ?? '');
      const type = error.match(/(?:Exception in thread "main" |Caused by: )([\w.]+)/)?.[1];
      const status = error.match(/\bHTTP [1-5][0-9]{2}\b/)?.[0];
      const part = String(err.stdout ?? '').includes('repeated-image sample:') ? 'live request' : 'offline regression';
      const context = [name, part, status, type || 'check failure'].filter(Boolean).join(' ');
      const pkg = feed.index.extensionList.extensions.find(row => row.name.replaceAll(' ', '') === name);
      const unchanged = candidates.get(pkg.packageName).versionName === pkg.versionName;
      // An HTTP refusal on an unchanged Kadr installation is inconclusive. Never waive a candidate's live tests.
      if (name === 'Kadr' && unchanged && part === 'live request' && status === 'HTTP 403' && type === 'java.io.IOException') {
        blocked.add(name);
        logs.push(String(err.stdout));
        console.warn('::warning::Kadr refused live access from this runner (HTTP 403). Existing version kept. New builds must pass live checks.');
        await summary('**Kadr live check unavailable** — HTTP 403 from this runner. The signed regression checks passed. The published version is unchanged.');
        continue;
      }
      console.error('::error::' + context);
      failed.push(context);
    }
  }
  if (failed.length) {
    await summary('Review required. ' + failed.join(', ') + '. Release held.');
    throw new Error('One or more signed readers failed. See the run summary.');
  }
  checkResults(logs.join('\n'), blocked);
  return blocked.size;
}

async function main() {
  assert(['check', 'publish'].includes(mode) && env.GITHUB_REF === branch);
  assert.equal(env.GITHUB_REPOSITORY, 'Idk-how-to-code010/tachimanga-staging');
  assert.equal(git('rev-parse', 'HEAD'), env.GITHUB_SHA);
  await mkdir(state, { recursive: true });
  const repo = repository(root, state);
  const base = writing ? repo.start() : env.GITHUB_SHA;
  const source = resolveQueue();
  if (writing) {
    assert.notEqual(source, 'current');
    assert.equal(source, env.TESTED_COMMIT);
  }
  const { release, feed } = await loadFeed();
  run('javac', ['-cp', env.APK_SIGNER, '-d', state, join(ci, 'tools/VerifyJar.java'), join(ci, 'tools/VerifyApk.java')]);
  const candidates = new Map();
  for (const pkg of feed.index.extensionList.extensions) {
    const files = {};
    for (const url of Object.values(pkg.resources)) {
      files[url.split('.').at(-1)] = await readFile(join(root, url.slice(raw.length + 41)));
    }
    const pair = await verifyPair(pkg, feed.index.signingKey, source, files);
    candidates.set(pkg.packageName, pair);
  }
  const plan = prepare(release, candidates);
  if (!writing) {
    const blocked = await chapterChecks(feed, candidates);
    await summary('All four signed regression checks passed. Live checks passed for ' + (readers.length - blocked) + ' of 4 readers.');
    if (!plan.updates.length) return summary('No new signed updates.');
    await check(plan.finalize('1'.repeat(40)).feed);
    assert.match(source, /^[a-f0-9]{40}$/);
    await appendFile(env.GITHUB_OUTPUT, 'tested=' + source + '\n');
    return summary('Ready to publish ' + plan.updates.join(', '));
  }
  assert(plan.updates.length > 0);
  const head = await publish({ repo, state, base, plan, check,
    verifyFiles: async (commit, entries) => {
      for (const [path, bytes] of entries) await retryPublic(() => publicBytes(raw + commit + '/' + path, bytes));
    },
    verifyIndex: next => retryPublic(() => publicBytes(next.url + '?verified=' + sha256(next.bytes), next.bytes)),
    save: async () => {},
  });
  await summary('Published ' + plan.updates.join(', ') + ' at ' + head);
}
await main();
