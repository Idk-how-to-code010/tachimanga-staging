import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { mkdir, unlink } from 'node:fs/promises';
import { sha256 } from './catalog.mjs';
import { makeIndexes, releaseCode } from './staging.mjs';
import { writeJson } from './store.mjs';

export const origin = 'https://github.com/Idk-how-to-code010/tachimanga-staging.git';
export const raw = 'https://raw.githubusercontent.com/Idk-how-to-code010/tachimanga-staging/';
const revision = /^[0-9a-f]{40}$/;
const kinds = ['jar', 'apk', 'png'];
const slugOf = pkg => pkg.packageName.slice('eu.kanade.tachiyomi.extension.ar.curated'.length);
const file = (pkg, version, kind) => 'assets/tachiyomi-ar.curated' + slugOf(pkg) + '-v' + version + '.' + kind;

export function checkedVersion(pkg, xml, apk) {
  const one = pattern => {
    const fields = [...xml.matchAll(pattern)];
    assert.equal(fields.length, 1, pkg.name + ' missing or duplicate manifest attribute');
    return fields[0][1];
  };
  const name = one(/\bpackage="([^"]+)"/g);
  const version = one(/\bandroid:versionName="([^"]+)"/g);
  const code = one(/\bandroid:versionCode="([^"]+)"/g);
  assert.equal(name, pkg.packageName, pkg.name + ' JAR identity mismatch');
  assert.equal(releaseCode(version), code, pkg.name + ' version mismatch');
  assert(apk.startsWith("package: name='" + name + "' versionCode='" + code + "' versionName='" + version + "'"),
    pkg.name + ' APK does not match JAR');
  assert(Number(code) >= Number(pkg.versionCode), pkg.name + ' version downgrade');
  return version;
}

export function currentFeed(release) {
  const feed = makeIndexes(release.assetCommit, release.daily?.pins)[1];
  const saved = release.feeds.find(row => row.url === feed.url);
  assert.equal(saved?.certificateSha256, feed.index.signingKey, 'Unexpected feed signer');
  assert.deepEqual(saved.packages, feed.index.extensionList.extensions, 'Unrecognized feed changes');
  assert.equal(sha256(feed.bytes), release.checksums[feed.path], 'Unexpected index hash');
  return feed;
}

// Produce a complete, immutable set of files before preparing any Git commits.
export function prepare(release, candidates) {
  const feed = currentFeed(release);
  const pins = {};
  const archive = { ...release.daily?.archive };
  const sums = { ...release.checksums };
  const additions = new Map();
  const updates = [];
  assert.equal(candidates.size, feed.index.extensionList.extensions.length, 'Incomplete set of signed readers');
  for (const pkg of feed.index.extensionList.extensions) {
    const item = candidates.get(pkg.packageName);
    assert(item, 'Missing ' + pkg.name);
    const { versionName, files } = item;
    const current = Number(pkg.versionCode);
    const next = Number(releaseCode(versionName));
    assert(next >= current, pkg.name + ' version downgrade');
    const commit = pkg.resources.jarUrl.slice(raw.length).split('/')[0];
    assert.match(commit, revision);
    for (const kind of kinds) {
      const old = file(pkg, pkg.versionName, kind);
      const path = file(pkg, versionName, kind);
      const bytes = files[kind];
      assert(Buffer.isBuffer(bytes) && bytes.length > 0, 'Missing ' + path);
      assert(sums[old], 'Missing verified hash for ' + old);
      if (current === next) {
        assert.equal(sha256(bytes), sums[old], pkg.name + ' same-version file changed');
      } else {
        assert(!Object.hasOwn(sums, path), 'Already published ' + path);
        archive[old] = sums[old];
        sums[path] = sha256(bytes);
        additions.set(path, bytes);
      }
    }
    pins[pkg.packageName] = { versionName, commit: next > current ? null : commit };
    if (next > current) updates.push(pkg.name + ' ' + versionName);
  }
  if (updates.length) {
    const lines = Object.entries(sums).filter(([path]) => path.startsWith('assets/') || path === 'LICENSE-MangaTime')
      .map(([path, digest]) => digest + '  ' + path).sort();
    const list = Buffer.from(lines.join('\n') + '\n');
    additions.set('SHA256SUMS', list);
    sums.SHA256SUMS = sha256(list);
  }
  return { additions, updates, finalize(commit) {
    assert.match(commit, revision);
    assert(updates.length, 'Nothing to publish');
    const next = structuredClone(release);
    next.assetCommit = commit;
    next.daily = { pins: structuredClone(pins), archive };
    for (const pin of Object.values(next.daily.pins)) pin.commit ??= commit;
    const changed = makeIndexes(commit, next.daily.pins)[1];
    next.feeds.find(row => row.url === changed.url).packages = changed.index.extensionList.extensions;
    next.checksums = { ...sums, [changed.path]: sha256(changed.bytes) };
    delete next.verifiedUtc;
    return { next, feed: changed };
  } };
}

// Use an isolated Git index. Never stage the working directory, sign files, or force a push.
export function repository(dir, state, expected = origin) {
  const git = (args, input, isolated = false) => execFileSync('git', args, {
    cwd: dir, input, timeout: 90000, windowsHide: true, encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never',
      ...(isolated ? { GIT_INDEX_FILE: join(state, 'publish.index') } : {}) },
    stdio: ['pipe', 'pipe', 'pipe'],
  }).trim();
  const remote = () => {
    for (const opt of [[], ['--push']]) {
      assert.equal(git(['remote', 'get-url', ...opt, '--all', 'origin']), expected, 'Unexpected Git remote');
    }
    const ref = git(['ls-remote', '--exit-code', 'origin', 'refs/heads/main']).split(/\s/)[0];
    assert.match(ref, revision);
    return ref;
  };
  const clean = () => {
    assert(!git(['status', '--porcelain', '--untracked-files=all']), 'Distribution checkout has local changes');
    return git(['rev-parse', 'HEAD']);
  };
  return {
    remote, clean,
    start() {
      const base = clean();
      assert.equal(base, remote(), 'Local distribution and GitHub differ');
      return base;
    },
    commit(parent, entries, message) {
      assert.match(parent, revision);
      git(['read-tree', parent], undefined, true);
      for (const [path, bytes] of entries) {
        assert(/^(custom\/index\.pb|SHA256SUMS|assets\/tachiyomi-ar\.curated(kadr|zenitho|mangatimetest|manga3asq)-v1\.6\.[1-9]\d{0,2}\.(jar|png|apk))$/.test(path), 'Unexpected publication path');
        const hash = git(['hash-object', '-w', '--stdin'], bytes);
        git(['update-index', '--add', '--cacheinfo', '100644,' + hash + ',' + path], undefined, true);
      }
      return git(['commit-tree', git(['write-tree'], undefined, true), '-p', parent, '-m', message]);
    },
    restore(parent, base) {
      return git(['commit-tree', git(['rev-parse', base + '^{tree}']), '-p', parent, '-m', 'Restore previous verified Arabic feed']);
    },
    push(parent, commit) {
      assert.equal(remote(), parent, 'Remote changed during update');
      git(['push', 'origin', commit + ':refs/heads/main']);
    },
    finish(base, target) {
      assert.equal(clean(), base, 'Local checkout changed during publication');
      git(['merge', '--ff-only', target]);
    },
  };
}

export async function publish({ repo, state, base, plan, check, verifyFiles, verifyIndex, save }) {
  const pending = join(state, 'pending.json');
  const message = plan.updates.join(', ');
  const assets = repo.commit(base, plan.additions, 'Stage signed Arabic extensions ' + message);
  const { next, feed } = plan.finalize(assets);
  await check(feed);
  const head = repo.commit(assets, [[feed.path, feed.bytes]], 'Publish Arabic extensions ' + message);
  await mkdir(state, { recursive: true });
  await writeJson(pending, { base, assets, head, next });
  try {
    repo.push(base, assets);
    await verifyFiles(assets, plan.additions);
    repo.push(assets, head);
    await verifyIndex(feed);
    assert.equal(repo.remote(), head, 'Concurrent GitHub change after publication');
  } catch (error) {
    const current = repo.remote();
    if (current === assets || current === head) {
      const rollback = repo.restore(current, base);
      repo.push(current, rollback);
      assert.equal(repo.remote(), rollback);
      repo.finish(base, rollback);
    } else if (current !== base) {
      throw new Error('Concurrent change. Review pending.json before retrying.', { cause: error });
    }
    await unlink(pending);
    throw new Error('Publication failed. Previous release retained. ' + error.message, { cause: error });
  }
  repo.finish(base, head);
  await save(next);
  await unlink(pending);
  return head;
}
