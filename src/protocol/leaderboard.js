import BufferReader from './binary-reader.js';

/** Read opcode 53 (FFA/Party) or opcode 54 (extra uint16 header) after the opcode byte. */
export function readLeaderboard(reader, { withHeader = false, ownName = '' } = {}) {
  if (withHeader) reader.getUint16();
  const entries = [];
  let rank = 0;
  let playersAmount = 0;
  while (!reader.endOfBuffer) {
    const flags = reader.getUint8();
    rank = flags & 1 ? reader.getUint16() : rank + 1;
    let name =
      flags & 2
        ? BufferReader.decodeUtf8(reader.readUTF8string())
        : 'unnamed cell';
    const accountId = flags & 4 ? reader.getUint32() : null;
    const isSelf = Boolean(flags & 8);
    if (isSelf && ownName) name = ownName;
    entries.push({
      rank,
      name,
      isSelf,
      accountId,
      isFriend: Boolean(flags & 16),
    });
    playersAmount = Math.max(playersAmount, rank);
  }
  return { entries, playersAmount };
}

/** Read opcode 50 (team mode proportions). */
export function readTeamLeaderboard(reader) {
  const count = reader.getUint32();
  const scores = [];
  for (let i = 0; i < count; i++) {
    scores.push(reader.getFloat32());
  }
  return scores;
}

/** Read opcode 69 (ghost cells: count + x/y/mass/flags, 13 bytes each). */
export function readGhostCells(reader) {
  const count = reader.getUint16();
  if (count * 13 > reader.maxIndex - reader.index) {
    throw new RangeError('Truncated ghost-cell packet.');
  }
  const cells = [];
  for (let i = 0; i < count; i++) {
    cells.push({
      x: reader.getInt32(),
      y: reader.getInt32(),
      mass: reader.getUint32(),
      flags: reader.getUint8(),
    });
  }
  return cells;
}
