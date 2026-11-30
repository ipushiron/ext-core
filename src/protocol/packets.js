import BufferWriter from './binary-writer.js';

export const PROTOCOL_VERSION = 23;

export function createHandshakePacket(opcode, version) {
  const writer = new BufferWriter(5);
  writer.writeUint8(opcode);
  writer.writeUint32(version);
  return writer.buffer;
}

/**
 * Protocol v23 spawn packet: opcode 0 + null-terminated UTF-8 nickname +
 * null-terminated token (empty string since reCAPTCHA is no longer required).
 */
export function createSpawnPacket(nickname, token = '') {
  const writer = new BufferWriter();
  writer.writeUint8(0);
  writer.writeUtf8String(nickname);
  writer.writeUtf8String(token);
  return writer.buffer;
}

export function createMovePacket(x, y, decryptionKey) {
  const writer = new BufferWriter(13);
  writer.writeUint8(16);
  writer.writeInt32(x | 0);
  writer.writeInt32(y | 0);
  writer.writeInt32(decryptionKey | 0);
  return writer.buffer;
}

export function createSimplePacket(opcode) {
  const writer = new BufferWriter(1);
  writer.writeUint8(opcode);
  return writer.buffer;
}

export function createPongPacket(pingValue) {
  const writer = new BufferWriter(3);
  writer.writeUint8(0xe3);
  writer.writeUint16(pingValue);
  return writer.buffer;
}
