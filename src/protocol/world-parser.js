import BufferReader from './binary-reader.js';

function rgbToHex(r, g, b) {
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/**
 * Parse Protocol v23 opcode 16 (viewport / world update) after the opcode byte.
 * Pure parser: returns structured eat events, upserted cells, and removed cell IDs.
 */
export function parseViewportUpdate(reader) {
  const eatCount = reader.getUint16();
  const eats = [];
  for (let i = 0; i < eatCount; i++) {
    eats.push({
      killerId: reader.getUint32(),
      victimId: reader.getUint32(),
    });
  }

  const cells = [];
  while (!reader.endOfBuffer) {
    const id = reader.getUint32();
    if (id === 0) break;

    const x = reader.getInt32();
    const y = reader.getInt32();
    const size = reader.getUint16();
    const flags = reader.getUint8();
    const extendedFlags = flags & 0x80 ? reader.getUint8() : 0;

    let color = null;
    if (flags & 0x02) {
      const r = reader.getUint8();
      const g = reader.getUint8();
      const b = reader.getUint8();
      color = rgbToHex(r, g, b);
    }

    const skin = flags & 0x04 ? reader.readUTF8string() : null;
    const name =
      flags & 0x08 ? BufferReader.decodeUtf8(reader.readUTF8string()) : null;
    const accountId = extendedFlags & 0x04 ? reader.getUint32() : null;

    cells.push({
      id,
      x,
      y,
      size,
      flags,
      extendedFlags,
      isVirus: Boolean(flags & 0x01),
      isAgitated: Boolean(flags & 0x10),
      isEjected: Boolean(flags & 0x20),
      isFood: Boolean(extendedFlags & 0x01),
      isFriend: Boolean(extendedFlags & 0x02),
      color,
      skin,
      name,
      accountId,
    });
  }

  const removals = [];
  if (!reader.endOfBuffer) {
    const removeCount = reader.getUint16();
    for (let i = 0; i < removeCount && !reader.endOfBuffer; i++) {
      removals.push(reader.getUint32());
    }
  }

  return { eats, cells, removals };
}

/** Parse opcode 64 (world border) after the opcode byte. */
export function parseBorderUpdate(reader) {
  const minX = reader.getFloat64();
  const minY = reader.getFloat64();
  const maxX = reader.getFloat64();
  const maxY = reader.getFloat64();
  let gameType = null;
  let serverName = null;
  if (reader.maxIndex - reader.index >= 4) {
    gameType = reader.getUint32();
    if (!reader.endOfBuffer) {
      serverName = reader.readDecodedUtf8String();
    }
  }
  return { minX, minY, maxX, maxY, gameType, serverName };
}
