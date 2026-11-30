const MURMUR_MULTIPLIER = 0x5bd1e995;

export function getServerHostname(address) {
  return new URL(address.includes('://') ? address : `wss://${address}`).hostname;
}

/**
 * Key seed rule:
 * - Portless routed endpoints (e.g. web-arenas-live-v25-0.../region/ip) include the path.
 * - Legacy host:port endpoints hash only the host before ':'.
 */
export function getClientKeyAddress(address) {
  if (typeof address !== 'string' || !address.trim()) {
    throw new TypeError('A game server address is required for key generation.');
  }
  let endpoint = address
    .trim()
    .replace(/^(?:https?|wss?):\/\//i, '')
    .split(/[?#]/, 1)[0];
  if (endpoint.indexOf('/') === endpoint.length - 1) {
    endpoint = endpoint.slice(0, -1);
  }
  return endpoint.split(':')[0];
}

export function generateClientKey(address, serverSeed) {
  const keyAddress = getClientKeyAddress(address);
  const bytes = new Uint8Array(keyAddress.length + serverSeed.byteLength);
  for (let index = 0; index < keyAddress.length; index++) {
    bytes[index] = keyAddress.charCodeAt(index);
  }
  bytes.set(serverSeed, keyAddress.length);

  let remaining = bytes.length - 1;
  let hash = remaining ^ 255;
  let offset = 0;
  const view = new DataView(bytes.buffer);
  while (remaining >= 4) {
    let block = Math.imul(view.getInt32(offset, true), MURMUR_MULTIPLIER);
    block = Math.imul(block ^ (block >>> 24), MURMUR_MULTIPLIER);
    hash = Math.imul(hash, MURMUR_MULTIPLIER) ^ block;
    offset += 4;
    remaining -= 4;
  }
  if (remaining === 3) hash ^= bytes[offset + 2] << 16;
  if (remaining >= 2) hash ^= bytes[offset + 1] << 8;
  if (remaining >= 1) {
    hash ^= bytes[offset];
    hash = Math.imul(hash, MURMUR_MULTIPLIER);
  }
  hash ^= hash >>> 13;
  hash = Math.imul(hash, MURMUR_MULTIPLIER);
  return hash ^ (hash >>> 15);
}

export function shiftKey(key) {
  key = Math.imul(key, MURMUR_MULTIPLIER);
  key = Math.imul(key ^ (key >>> 24), MURMUR_MULTIPLIER) ^ 0x6d00517;
  key = Math.imul(key ^ (key >>> 13), MURMUR_MULTIPLIER);
  return key ^ (key >>> 15);
}

export function xorBuffer(buffer, key) {
  const bytes = ArrayBuffer.isView(buffer)
    ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    : new Uint8Array(buffer);
  for (let index = 0; index < bytes.length; index++) {
    bytes[index] ^= (key >>> ((index % 4) * 8)) & 255;
  }
  return buffer;
}

export class ProtocolKeys {
  constructor() {
    this.decryptionKey = null;
    this.encryptionKey = null;
    this.clientVersion = null;
  }

  reset() {
    this.decryptionKey = null;
    this.encryptionKey = null;
    this.clientVersion = null;
  }

  establish(serverKey, address, seed) {
    this.decryptionKey = serverKey;
    this.encryptionKey = generateClientKey(address, seed);
  }

  encrypt(buffer) {
    if (this.encryptionKey == null) return false;
    xorBuffer(buffer, this.encryptionKey);
    return true;
  }

  decrypt(buffer) {
    if (this.decryptionKey != null) {
      xorBuffer(buffer, this.decryptionKey ^ this.clientVersion);
    }
  }

  shiftEncryptionKey() {
    this.encryptionKey = shiftKey(this.encryptionKey);
  }

  shiftDecryptionKey() {
    if (this.decryptionKey != null) {
      this.decryptionKey = shiftKey(this.decryptionKey);
    }
  }
}
