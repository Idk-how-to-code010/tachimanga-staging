import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';

export async function readJson(path, missing = null) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return missing;
    throw error;
  }
}

export async function atomicWrite(path, bytes) {
  await mkdir(dirname(path), { recursive: true });
  const temp = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, bytes, { flag: 'wx' });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

export function writeJson(path, value) {
  return atomicWrite(path, JSON.stringify(value, null, 2) + '\n');
}

export async function locked(directory, action) {
  await mkdir(directory, { recursive: true });
  const path = join(directory, 'write.lock');
  let lock;
  try {
    lock = await open(path, 'wx');
  } catch (error) {
    if (error.code === 'EEXIST') throw new Error('Local state is locked by another operation. See docs/OPERATOR.md if the process ended.');
    throw error;
  }
  try {
    await lock.writeFile(String(process.pid) + '\n');
    return await action();
  } finally {
    await lock.close();
    await rm(path, { force: true });
  }
}

