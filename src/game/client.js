import BufferReader from '../protocol/binary-reader.js';
import { ProtocolKeys } from '../protocol/keys.js';
import {
  PROTOCOL_VERSION,
  createHandshakePacket,
  createMovePacket,
  createPongPacket,
  createSimplePacket,
  createSpawnPacket,
} from '../protocol/packets.js';
import {
  LOGIN_ACK_OPCODE,
  MOBILE_DATA_OPCODE,
  MobileMessageType,
  createLoginPacket,
  describeDisconnectReason,
} from '../protocol/account-protocol.js';
import { decodeMobileMessage } from '../protocol/protobuf.js';
import {
  readGhostCells,
  readLeaderboard,
  readTeamLeaderboard,
} from '../protocol/leaderboard.js';
import { parseBorderUpdate, parseViewportUpdate } from '../protocol/world-parser.js';
import { createGameSocketURL } from '../protocol/server-address.js';

export class GameClient {
  constructor({
    masterClient,
    authManager,
    world,
    onConnected = () => {},
    onDisconnected = () => {},
    onSpawned = () => {},
    onDeath = () => {},
    onLeaderboard = () => {},
    onStatus = () => {},
    onMobileMessage = () => {},
  }) {
    this.masterClient = masterClient;
    this.authManager = authManager;
    this.world = world;
    this.onConnected = onConnected;
    this.onDisconnected = onDisconnected;
    this.onSpawned = onSpawned;
    this.onDeath = onDeath;
    this.onLeaderboard = onLeaderboard;
    this.onStatus = onStatus;
    this.onMobileMessage = onMobileMessage;

    this.socket = null;
    this.keys = new ProtocolKeys();
    this.connectionGeneration = 0;
    this.handshakeComplete = false;
    this.loginSent = false;
    this.loggedInOnServer = false;
    this.pendingNick = null;
    this.currentNick = '';
    this.currentAddress = '';
    this.currentSocketUrl = '';
    this.currentPartyToken = '';
    this.currentMode = ':ffa';
    this.currentRegion = '';
    this.lastDisconnect = null;
  }

  get isOpen() {
    return this.socket !== null && this.socket.readyState === WebSocket.OPEN;
  }

  get isReady() {
    return this.isOpen && this.handshakeComplete;
  }

  disconnect() {
    this.connectionGeneration++;
    this.handshakeComplete = false;
    this.loginSent = false;
    this.loggedInOnServer = false;
    this.keys.reset();
    if (this.socket) {
      const ws = this.socket;
      this.socket = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      try {
        ws.close();
      } catch {
        // Ignore close errors.
      }
    }
  }

  async connectRegion(region, mode = ':ffa') {
    const generation = ++this.connectionGeneration;
    this.currentRegion = region;
    this.currentMode = mode || ':ffa';
    this.currentPartyToken = '';
    this.onStatus('Finding server...');
    try {
      const server = await this.masterClient.getServer(region, this.currentMode);
      if (generation !== this.connectionGeneration) return null;
      const endpoint = server?.endpoints?.https || server?.endpoints?.http;
      if (!endpoint) throw new Error('Master server did not return a game endpoint.');
      this.currentPartyToken = server.token || '';
      this.connectToAddress(endpoint, this.currentPartyToken);
      return server;
    } catch (error) {
      if (generation === this.connectionGeneration) {
        console.warn('[Agar] Server discovery failed:', error.message);
        this.onStatus(`Connection failed: ${error.message}`);
      }
      throw error;
    }
  }

  async createParty(region) {
    const generation = ++this.connectionGeneration;
    this.currentRegion = region;
    this.currentMode = ':party';
    const server = await this.masterClient.getPartyServer(region, ':party');
    if (generation !== this.connectionGeneration) return null;
    const endpoint = server?.endpoints?.https || server?.endpoints?.http;
    if (!endpoint) throw new Error('Master server did not return a party endpoint.');
    this.currentPartyToken = server.token;
    this.connectToAddress(endpoint, server.token);
    return server;
  }

  async joinParty(region, token) {
    const generation = ++this.connectionGeneration;
    this.currentRegion = region;
    this.currentMode = ':party';
    const server = await this.masterClient.joinParty(region, ':party', token);
    if (generation !== this.connectionGeneration) return null;
    const endpoint = server?.endpoints?.https || server?.endpoints?.http;
    if (!endpoint) throw new Error('Master server did not return a party endpoint.');
    this.currentPartyToken = token;
    this.connectToAddress(endpoint, token);
    return server;
  }

  connectToAddress(address, partyToken = '') {
    this.disconnect();
    const generation = this.connectionGeneration;
    this.world.reset();
    this.currentAddress = address;
    this.currentPartyToken = partyToken;
    this.currentSocketUrl = createGameSocketURL(address, partyToken);
    this.onStatus('Connecting...');

    const ws = new WebSocket(this.currentSocketUrl);
    ws.binaryType = 'arraybuffer';
    this.socket = ws;

    ws.onopen = () => {
      if (generation !== this.connectionGeneration) return;
      const version = this.masterClient.version.clientVersion;
      this.keys.clientVersion = version;
      ws.send(createHandshakePacket(254, PROTOCOL_VERSION));
      ws.send(createHandshakePacket(255, version));
    };

    ws.onmessage = (event) => {
      if (generation !== this.connectionGeneration) return;
      if (!(event.data instanceof ArrayBuffer)) return;
      this.handleRawMessage(event.data);
    };

    ws.onerror = (event) => {
      if (generation !== this.connectionGeneration) return;
      console.warn('[Agar] Socket error', event);
    };

    ws.onclose = (event) => {
      if (generation !== this.connectionGeneration) return;
      this.handshakeComplete = false;
      this.loginSent = false;
      this.loggedInOnServer = false;
      this.lastDisconnect = {
        code: event.code,
        reason: event.reason || 'Socket closed',
        source: 'websocket',
      };
      this.onDisconnected(this.lastDisconnect);
    };
  }

  sendEncrypted(buffer) {
    if (!this.isReady) return false;
    const raw = buffer instanceof ArrayBuffer ? buffer : buffer.buffer;
    const copy = raw.slice(0);
    if (!this.keys.encrypt(copy)) return false;
    this.socket.send(copy);
    this.keys.shiftEncryptionKey();
    return true;
  }

  spawn(nickname) {
    this.currentNick = String(nickname ?? '');
    if (!this.isReady) {
      this.pendingNick = this.currentNick;
      return false;
    }
    this.pendingNick = null;
    this.world.isSpectating = false;
    // reCAPTCHA is no longer required; send empty token string.
    return this.sendEncrypted(createSpawnPacket(this.currentNick, ''));
  }

  spectate() {
    this.pendingNick = null;
    this.world.isSpectating = true;
    return this.sendEncrypted(createSimplePacket(1));
  }

  sendMove(x, y) {
    if (!this.isReady || this.keys.decryptionKey == null) return false;
    return this.sendEncrypted(createMovePacket(x, y, this.keys.decryptionKey));
  }

  sendSplit() {
    return this.sendEncrypted(createSimplePacket(17));
  }

  sendEject() {
    return this.sendEncrypted(createSimplePacket(21));
  }

  sendKeyQDown() {
    return this.sendEncrypted(createSimplePacket(18));
  }

  sendKeyQUp() {
    return this.sendEncrypted(createSimplePacket(19));
  }

  async sendAccountLogin() {
    if (!this.isReady || this.loginSent || this.loggedInOnServer) return false;
    const creds = await this.authManager.getValidCredentials();
    if (!creds || !this.isReady || this.loginSent || this.loggedInOnServer) {
      return false;
    }
    const packet = createLoginPacket({
      token: creds.token,
      realm: creds.realm,
      versionString: this.masterClient.version.versionString,
    });
    this.loginSent = this.sendEncrypted(packet);
    return this.loginSent;
  }

  handleRawMessage(buffer) {
    if (!buffer.byteLength) return;
    this.keys.decrypt(buffer);
    const reader = new BufferReader(buffer);
    this.dispatchPacket(reader);
  }

  dispatchPacket(reader) {
    const opcode = reader.getUint8();
    switch (opcode) {
      case 16: {
        const update = parseViewportUpdate(reader);
        const { spawnedNow, diedNow } = this.world.applyViewportUpdate(update);
        if (spawnedNow) this.onSpawned();
        if (diedNow) this.onDeath();
        break;
      }
      case 17: {
        this.world.camera.targetX = reader.getFloat32();
        this.world.camera.targetY = reader.getFloat32();
        this.world.camera.targetScale = reader.getFloat32();
        break;
      }
      case 18: {
        this.keys.shiftDecryptionKey();
        this.world.clearEntities();
        break;
      }
      case 20: {
        this.world.ownedIds.clear();
        break;
      }
      case 32: {
        this.world.claimCell(reader.getUint32());
        break;
      }
      case 50: {
        this.world.teamScores = readTeamLeaderboard(reader);
        this.world.leaderboard = [];
        this.onLeaderboard();
        break;
      }
      case 53: {
        const board = readLeaderboard(reader, {
          withHeader: false,
          ownName: this.currentNick,
        });
        this.world.teamScores = null;
        this.world.leaderboard = board.entries;
        this.world.playersAmount = board.playersAmount;
        this.onLeaderboard();
        break;
      }
      case 54: {
        const board = readLeaderboard(reader, {
          withHeader: true,
          ownName: this.currentNick,
        });
        this.world.teamScores = null;
        this.world.leaderboard = board.entries;
        this.world.playersAmount = board.playersAmount;
        this.onLeaderboard();
        break;
      }
      case 64: {
        const border = parseBorderUpdate(reader);
        this.world.setBorder(border);
        break;
      }
      case 69: {
        this.world.ghostCells = readGhostCells(reader);
        break;
      }
      case MOBILE_DATA_OPCODE: {
        this.handleMobileData(reader);
        break;
      }
      case LOGIN_ACK_OPCODE: {
        this.loggedInOnServer = true;
        break;
      }
      case 114: {
        console.warn('[Agar] Spectate slots are full.');
        break;
      }
      case 226: {
        const pingVal = reader.getUint16();
        this.sendEncrypted(createPongPacket(pingVal));
        break;
      }
      case 241: {
        const serverKey = reader.getUint32();
        const seed = reader.readRemainingBytes();
        this.keys.establish(serverKey, this.currentAddress, seed);
        this.handshakeComplete = true;
        this.onConnected();
        this.sendAccountLogin().catch((err) =>
          console.warn('[Agar] Account login failed:', err?.message || err),
        );
        if (this.pendingNick !== null) {
          this.spawn(this.pendingNick);
        }
        break;
      }
      case 255: {
        reader.decompressMessage();
        this.dispatchPacket(reader);
        break;
      }
      default:
        break;
    }
  }

  handleMobileData(reader) {
    try {
      const envelope = decodeMobileMessage(reader.readRemainingBytes());
      const message = envelope.uncompressedData;
      this.onMobileMessage(message);
      if (message.type === MobileMessageType.LoginResponse) {
        this.loggedInOnServer = true;
        const field = message.loginResponseField;
        if (field?.userInfo) {
          this.authManager.updateFromServerUserInfo(
            field.userInfo,
            field.userWallet || [],
          );
        }
        if (
          field?.latestConfiguration &&
          String(field.latestConfiguration) !== this.masterClient.configId
        ) {
          this.masterClient
            .refreshGameConfiguration(field.latestConfiguration)
            .catch(() => {});
        }
      } else if (message.type === MobileMessageType.Disconnect) {
        this.loggedInOnServer = false;
        this.loginSent = false;
        const reasonCode = message.disconnectField?.reason;
        const reason = describeDisconnectReason(reasonCode);
        this.lastDisconnect = {
          reason,
          reasonCode,
          source: 'protobuf',
        };
        if ([11, 14, 15].includes(reasonCode)) {
          this.authManager.invalidateActiveCredentials();
        }
        console.warn('[Agar] Server disconnected account:', reason);
      } else if (message.type === MobileMessageType.ConfigurationChange) {
        this.masterClient.refreshGameConfiguration().catch(() => {});
      }
    } catch (error) {
      console.warn('[Agar] Invalid mobile protobuf packet:', error.message);
    }
  }

  getDiagnosticState() {
    return {
      protocolVersion: PROTOCOL_VERSION,
      clientVersion: this.masterClient.version,
      configId: this.masterClient.configId,
      address: this.currentAddress,
      socketUrl: this.currentSocketUrl,
      partyToken: this.currentPartyToken,
      mode: this.currentMode,
      region: this.currentRegion,
      connected: this.isOpen,
      handshakeComplete: this.handshakeComplete,
      loggedInOnServer: this.loggedInOnServer,
      lastDisconnect: this.lastDisconnect,
      auth: this.authManager.snapshot(),
    };
  }
}
