import test from 'node:test';
import assert from 'node:assert/strict';

import BufferReader from '../src/protocol/binary-reader.js';
import BufferWriter from '../src/protocol/binary-writer.js';
import {
  ProtocolKeys,
  generateClientKey,
  getClientKeyAddress,
  shiftKey,
  xorBuffer,
} from '../src/protocol/keys.js';
import {
  PROTOCOL_VERSION,
  createHandshakePacket,
  createMovePacket,
  createPongPacket,
  createSpawnPacket,
} from '../src/protocol/packets.js';
import {
  decodeBouncerRequest,
  decodeMobileMessage,
  encodeBouncerRequest,
} from '../src/protocol/protobuf.js';
import {
  AuthRealm,
  MOBILE_DATA_OPCODE,
  MobileMessageType,
  createLoginPacket,
  describeDisconnectReason,
} from '../src/protocol/account-protocol.js';
import {
  MasterClient,
  SUPPORT_PROTO_VERSION,
} from '../src/protocol/master-client.js';
import {
  createGameSocketURL,
  createServerToken,
  decodeAddressToken,
  parseRoomInput,
} from '../src/protocol/server-address.js';
import {
  readGhostCells,
  readLeaderboard,
  readTeamLeaderboard,
} from '../src/protocol/leaderboard.js';
import {
  parseBorderUpdate,
  parseViewportUpdate,
} from '../src/protocol/world-parser.js';

test('getClientKeyAddress preserves routed path for portless arenas and strips port for legacy hosts', () => {
  assert.equal(
    getClientKeyAddress(
      'wss://web-arenas-live-v25-0.agario.miniclippt.com/ap-northeast-1/10-20-30-40?party_id=ABC123',
    ),
    'web-arenas-live-v25-0.agario.miniclippt.com/ap-northeast-1/10-20-30-40',
  );
  assert.equal(
    getClientKeyAddress('wss://live-arena-abcde.agar.io:443/'),
    'live-arena-abcde.agar.io',
  );
});

test('ProtocolKeys encrypt/decrypt and key shifting are deterministic', () => {
  const keys = new ProtocolKeys();
  keys.clientVersion = 31129;
  const seed = new Uint8Array([1, 2, 3, 4, 0]);
  keys.establish(0x12345678, 'web-arenas-live-v25-0.agario.miniclippt.com/us-east-1/1-2-3-4', seed);

  const original = new Uint8Array([0, 65, 66, 67, 0, 0]);
  const payload = original.slice();
  assert.equal(keys.encrypt(payload), true);
  assert.notDeepEqual(payload, original);
  xorBuffer(payload, keys.encryptionKey);
  assert.deepEqual(payload, original);

  const encBefore = keys.encryptionKey;
  keys.shiftEncryptionKey();
  assert.equal(keys.encryptionKey, shiftKey(encBefore));

  const keyFromHelper = generateClientKey(
    'web-arenas-live-v25-0.agario.miniclippt.com/us-east-1/1-2-3-4',
    seed,
  );
  assert.equal(encBefore, keyFromHelper);
});

test('v23 handshake, spawn (empty captcha), move, and pong packets encode accurately', () => {
  const hs = new BufferReader(createHandshakePacket(254, PROTOCOL_VERSION));
  assert.equal(hs.getUint8(), 254);
  assert.equal(hs.getUint32(), 23);

  const spawn = new BufferReader(createSpawnPacket('テスト', ''));
  assert.equal(spawn.getUint8(), 0);
  assert.equal(spawn.readDecodedUtf8String(), 'テスト');
  assert.equal(spawn.readDecodedUtf8String(), '');
  assert.equal(spawn.endOfBuffer, true);

  const move = new BufferReader(createMovePacket(1234, -5678, 0x01020304));
  assert.equal(move.getUint8(), 16);
  assert.equal(move.getInt32(), 1234);
  assert.equal(move.getInt32(), -5678);
  assert.equal(move.getInt32(), 0x01020304);

  const pong = new BufferReader(createPongPacket(4321));
  assert.equal(pong.getUint8(), 0xe3);
  assert.equal(pong.getUint16(), 4321);
});

test('Bouncer and Mobile Protobuf encode/decode round-trip', () => {
  const bouncerBytes = encodeBouncerRequest({
    region: 'JP-Tokyo',
    mode: ':ffa',
    friends: ['fb_1', 'fb_2'],
  });
  const decodedBouncer = decodeBouncerRequest(bouncerBytes);
  assert.equal(decodedBouncer.regionInfoField.region, 'JP-Tokyo');
  assert.equal(decodedBouncer.regionInfoField.gamemode, ':ffa');
  assert.deepEqual(decodedBouncer.findServerWithFriendsField.friendFacebookId, [
    'fb_1',
    'fb_2',
  ]);

  const loginBuf = new Uint8Array(
    createLoginPacket({
      token: 'secret-token',
      realm: AuthRealm.Google,
      versionString: '3.11.29',
    }),
  );
  assert.equal(loginBuf[0], MOBILE_DATA_OPCODE);
  const envelope = decodeMobileMessage(loginBuf.slice(1));
  assert.equal(envelope.uncompressedData.type, MobileMessageType.LoginRequest);
  assert.equal(envelope.uncompressedData.loginRequestField.realm, 4);
  assert.equal(
    envelope.uncompressedData.loginRequestField.tokens.auth,
    'secret-token',
  );
  assert.equal(
    envelope.uncompressedData.loginRequestField.device.version,
    '3.11.29',
  );
  assert.equal(describeDisconnectReason(11), 'Not authorized by realm (11)');
});

test('MasterClient uses mocked fetch for version, config, and party create/join', async () => {
  const requests = [];
  const mockFetch = async (url, options = {}) => {
    requests.push({ url, options });
    if (url.endsWith('/mc/agario.js')) {
      return { ok: true, text: async () => 'var versionString = "3.11.35";' };
    }
    if (url.endsWith('/getLatestID')) {
      return { ok: true, text: async () => '10934' };
    }
    if (url.endsWith('/GameConfiguration.json')) {
      return { ok: true, json: async () => ({ gameConfig: { ok: true } }) };
    }
    if (url.endsWith('/v4/createToken')) {
      return { ok: true, json: async () => ({ token: 'PARTY1' }) };
    }
    if (url.endsWith('/v4/findServer')) {
      return {
        ok: true,
        json: async () => ({
          endpoints: {
            https: 'web-arenas-live-v25-0.agario.miniclippt.com/ap-northeast-1/1-2-3-4',
          },
        }),
      };
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const client = new MasterClient({
    fetch: mockFetch,
    storage: null,
    onWarning: () => {},
  });

  const created = await client.getPartyServer('JP-Tokyo', ':party');
  assert.equal(client.version.clientVersion, 31135);
  assert.equal(client.configId, '10934');
  assert.equal(created.token, 'PARTY1');

  const findReq = requests.find((r) => r.url.endsWith('/v4/findServer'));
  assert.equal(findReq.options.headers['x-support-proto-version'], SUPPORT_PROTO_VERSION);
  assert.equal(findReq.options.headers['x-client-version'], '31135');

  const joined = await client.joinParty('JP-Tokyo', ':party', 'JOIN99');
  assert.equal(joined.token, 'JOIN99');
});

test('server-address preserves routed paths, attaches party_id, and round-trips compact tokens', () => {
  const url = createGameSocketURL(
    'web-arenas-live-v25-0.agario.miniclippt.com/ap-northeast-1/10-20-30-40',
    'XYZ123',
  );
  assert.equal(
    url,
    'wss://web-arenas-live-v25-0.agario.miniclippt.com/ap-northeast-1/10-20-30-40?party_id=XYZ123',
  );

  const tokenInfo = createServerToken(url);
  assert.equal(tokenInfo.partyToken, 'XYZ123');
  assert.equal(
    decodeAddressToken(tokenInfo.serverToken),
    'web-arenas-live-v25-0.agario.miniclippt.com/ap-northeast-1/10-20-30-40',
  );

  assert.deepEqual(parseRoomInput('agar.io/#ABC123'), {
    kind: 'party',
    mode: ':party',
    partyToken: 'ABC123',
  });
});

test('parseViewportUpdate and parseBorderUpdate decode v23 binary payloads', () => {
  const writer = new BufferWriter();
  // 1 eat event
  writer.writeUint16(1);
  writer.writeUint32(100);
  writer.writeUint32(200);
  // 1 player cell (flags: color=0x02 | skin=0x04 | name=0x08 | ext=0x80)
  writer.writeUint32(100);
  writer.writeInt32(500);
  writer.writeInt32(-250);
  writer.writeUint16(64);
  writer.writeUint8(0x02 | 0x04 | 0x08 | 0x80);
  writer.writeUint8(0x04); // accountId present
  writer.writeUint8(255);
  writer.writeUint8(16);
  writer.writeUint8(32);
  writer.writeUtf8String('%doge');
  writer.writeUtf8String('Player1');
  writer.writeUint32(777);
  // end of cells
  writer.writeUint32(0);
  // 1 removal (uint16 count)
  writer.writeUint16(1);
  writer.writeUint32(300);

  const parsed = parseViewportUpdate(new BufferReader(writer.buffer));
  assert.deepEqual(parsed.eats, [{ killerId: 100, victimId: 200 }]);
  assert.equal(parsed.cells.length, 1);
  assert.equal(parsed.cells[0].color, '#ff1020');
  assert.equal(parsed.cells[0].skin, '%doge');
  assert.equal(parsed.cells[0].name, 'Player1');
  assert.equal(parsed.cells[0].accountId, 777);
  assert.deepEqual(parsed.removals, [300]);

  const bw = new BufferWriter();
  bw.writeFloat64(-7071);
  bw.writeFloat64(-7071);
  bw.writeFloat64(7071);
  bw.writeFloat64(7071);
  bw.writeUint32(0);
  bw.writeUtf8String('arena-1');
  const border = parseBorderUpdate(new BufferReader(bw.buffer));
  assert.equal(border.minX, -7071);
  assert.equal(border.maxY, 7071);
  assert.equal(border.serverName, 'arena-1');
});

test('leaderboard, team scores, and ghost cells parse cleanly', () => {
  const lw = new BufferWriter();
  lw.writeUint8(0x02); // rank 1 implicit, has name
  lw.writeUtf8String('Alpha');
  lw.writeUint8(0x01 | 0x08); // explicit rank, isSelf
  lw.writeUint16(15);
  const board = readLeaderboard(new BufferReader(lw.buffer), {
    withHeader: false,
    ownName: 'Me',
  });
  assert.equal(board.playersAmount, 15);
  assert.equal(board.entries[0].name, 'Alpha');
  assert.equal(board.entries[1].rank, 15);
  assert.equal(board.entries[1].name, 'Me');
  assert.equal(board.entries[1].isSelf, true);

  const tw = new BufferWriter();
  tw.writeUint32(3);
  tw.writeFloat32(0.5);
  tw.writeFloat32(0.25);
  tw.writeFloat32(0.25);
  const teams = readTeamLeaderboard(new BufferReader(tw.buffer));
  assert.equal(teams.length, 3);
  assert.ok(Math.abs(teams[0] - 0.5) < 1e-6);

  const gw = new BufferWriter();
  gw.writeUint16(1);
  gw.writeInt32(100);
  gw.writeInt32(200);
  gw.writeUint32(500);
  gw.writeUint8(1);
  const ghosts = readGhostCells(new BufferReader(gw.buffer));
  assert.deepEqual(ghosts, [{ x: 100, y: 200, mass: 500, flags: 1 }]);
});
