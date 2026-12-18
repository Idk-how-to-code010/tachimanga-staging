import { gunzipSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const recordId = /^(0|-?[1-9][0-9]*)$/;
export const packageId = /^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*){2,}$/;
export const digestId = /^[0-9a-f]{64}$/;
export const languageId = /^(?:other|[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?)$/;
const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const warnings = ['CONTENT_WARNING_UNSPECIFIED', 'CONTENT_WARNING_SAFE', 'CONTENT_WARNING_MIXED', 'CONTENT_WARNING_NSFW'];

const source = { id: [1, 'i64'], name: [2, 'text'], language: [3, 'text'], homeUrl: [4, 'text'], mirrorUrls: [5, 'text', true], message: [7, 'text'] };
const resources = { apkUrl: [1, 'text'], iconUrl: [2, 'text'], jarUrl: [501, 'text'] };
const extension = { name: [1, 'text'], packageName: [2, 'text'], resources: [3, resources], extensionLib: [4, 'text'],
  versionCode: [5, 'i64'], versionName: [6, 'text'], contentWarning: [7, 'enum'], sources: [8, source, true] };
const contact = { website: [1, 'text'], discord: [2, 'text'] };
const index = { name: [1, 'text'], badgeLabel: [2, 'text'], signingKey: [3, 'text'], contact: [4, contact], iconUrl: [5, 'text'],
  extensionList: [101, { extensions: [1, extension, true] }], extensionListUrl: [102, 'text'] };

function readMessage(bytes, schema) {
  const fields = new Map(Object.entries(schema).map(([name, [id, type, repeated]]) => [id, { name, type, repeated }]));
  const result = {};
  let pos = 0;
  function readVarint() {
    let value = 0n;
    for (let i = 0; i < 10 && pos < bytes.length; i++) {
      const byte = bytes[pos++];
      if (i === 9 && byte > 1) break;
      value |= BigInt(byte & 127) << BigInt(i * 7);
      if (byte < 128) return value;
    }
    throw new Error('Malformed protobuf varint');
  }
  while (pos < bytes.length) {
    const tag = readVarint();
    if (tag < 8n || tag > 0xffffffffn) throw new Error('Invalid protobuf tag');
    const wire = Number(tag & 7n);
    const id = Number(tag >> 3n);
    const field = fields.get(id);
    let value;
    if (wire === 0) value = readVarint();
    else if (wire === 2) {
      const size = readVarint();
      if (size > BigInt(bytes.length - pos)) throw new Error('Truncated protobuf data');
      value = bytes.subarray(pos, pos + Number(size));
      pos += Number(size);
    } else if (wire === 1 || wire === 5) {
      pos += wire === 1 ? 8 : 4;
      if (pos > bytes.length) throw new Error('Truncated protobuf fixed field');
    } else throw new Error('Unsupported protobuf wire type');
    if (!field) continue;

    const { name, type, repeated } = field;
    const numeric = type === 'i64' || type === 'enum';
    if (wire !== (numeric ? 0 : 2)) throw new Error('Wrong protobuf wire type for ' + name);
    if (!repeated && Object.hasOwn(result, name)) throw new Error('Duplicate protobuf field ' + name);
    if (type === 'i64') value = BigInt.asIntN(64, value).toString();
    else if (type === 'enum') {
      if (value > 0x7fffffffn) throw new Error('Enum out of range');
      value = warnings[Number(value)] ?? Number(value);
    } else if (type === 'text') value = utf8.decode(value);
    else value = readMessage(value, type);

    if (repeated) (result[name] ??= []).push(value);
    else result[name] = value;
  }
  return result;
}

function varint(value) {
  const bytes = [];
  let n = BigInt.asUintN(64, BigInt(value));
  while (n > 127n) {
    bytes.push(Number(n & 127n) | 128);
    n >>= 7n;
  }
  bytes.push(Number(n));
  return Buffer.from(bytes);
}

function writeMessage(object, schema) {
  const output = [];
  for (const [key, [id, type, repeated]] of Object.entries(schema)) {
    if (!Object.hasOwn(object, key)) continue;
    for (const value of repeated ? object[key] : [object[key]]) {
      if (type === 'i64' || type === 'enum') {
        const encoded = type === 'enum' && typeof value === 'string' ? warnings.indexOf(value) : value;
        output.push(varint(id * 8), varint(encoded));
      } else {
        const bytes = type === 'text' ? Buffer.from(value, 'utf8') : writeMessage(value, type);
        output.push(varint(id * 8 + 2), varint(bytes.length), bytes);
      }
    }
  }
  return Buffer.concat(output);
}

export function validId(id) {
  return typeof id === 'string' && recordId.test(id) && BigInt.asIntN(64, BigInt(id)).toString() === id;
}

export function urlHost(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    return url.hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return '';
  }
}

export function httpsUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('https://') || !urlHost(value)) return false;
  const url = new URL(value);
  return !url.port && !url.hash && url.hostname === urlHost(value);
}

function verifyMetadata(pkg) {
  if (!packageId.test(pkg.packageName ?? '') || !pkg.name?.trim() || !pkg.versionName?.trim() || !pkg.extensionLib?.trim()
    || !validId(pkg.versionCode) || BigInt(pkg.versionCode) <= 0n || !httpsUrl(pkg.resources?.jarUrl)
    || ['apkUrl', 'iconUrl'].some(key => pkg.resources[key] && !httpsUrl(pkg.resources[key]))
    || !Array.isArray(pkg.sources) || pkg.sources.length === 0) {
    throw new Error('Invalid extension metadata for ' + (pkg.packageName ?? '(missing package)'));
  }

  const ids = new Set();
  for (const item of pkg.sources) {
    if (!validId(item.id) || !item.name?.trim() || !languageId.test(item.language ?? '')
      || (item.homeUrl && !URL.canParse(item.homeUrl)) || (item.mirrorUrls ?? []).some(url => !urlHost(url))) {
      throw new Error('Invalid source metadata in ' + pkg.packageName);
    }
    if (ids.has(item.id)) throw new Error('Duplicate source ID within ' + pkg.packageName + ': ' + item.id);
    ids.add(item.id);
  }
}

export function decodeCatalog(bytes, minimum = 1) {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error('Expected a gzip-compressed protobuf index');
  const catalog = readMessage(gunzipSync(bytes, { maxOutputLength: 32 * 1024 * 1024 }), index);
  const packages = catalog.extensionList?.extensions;
  if (!catalog.name?.trim() || !digestId.test(catalog.signingKey ?? '') || catalog.extensionListUrl
    || !packages || packages.length < minimum) {
    throw new Error('Invalid or suspiciously small inline catalog (minimum ' + minimum + ' packages)');
  }
  const names = new Set();
  for (const pkg of packages) {
    verifyMetadata(pkg);
    if (names.has(pkg.packageName)) throw new Error('Duplicate package ' + pkg.packageName);
    names.add(pkg.packageName);
  }
  return catalog;
}

export function encodeCatalog(catalog) {
  return gzipSync(writeMessage(catalog, index), { level: 9 });
}

export function counts(packages) {
  const languages = {};
  let sources = 0;
  for (const pkg of packages) {
    for (const item of pkg.sources) {
      sources++;
      languages[item.language] = (languages[item.language] ?? 0) + 1;
    }
  }
  return { packages: packages.length, sources, jars: packages.filter(pkg => pkg.resources.jarUrl).length, languages };
}

