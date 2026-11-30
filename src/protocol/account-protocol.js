import { encodeMobileMessage } from './protobuf.js';

export const MOBILE_DATA_OPCODE = 102;
export const LOGIN_ACK_OPCODE = 103;
export const AuthRealm = Object.freeze({
  Facebook: 2,
  Google: 4,
});

export const MobileMessageType = Object.freeze({
  LoginRequest: 10,
  LoginResponse: 11,
  Disconnect: 20,
  Reconnect: 21,
  NoProperResponse: 22,
  ConfigurationChange: 33,
  ServerGoingOffline: 34,
  GameOver: 62,
  SoftPurchaseRequest: 70,
  SoftPurchaseResponse: 71,
  UpdateUserSettingsRequest: 80,
  UpdateUserSettingsResponse: 81,
  ActivateTimedEventRequest: 110,
  ActivateTimedEventResponse: 111,
  ActivateBoostRequest: 112,
  ActivateBoostResponse: 113,
  ActivateQuestRequest: 114,
  ActivateQuestResponse: 115,
  UserTimedEventUpdates: 116,
  UserLeaguesInfoRequest: 130,
  UserLeaguesInfoResponse: 131,
  UserSkinsCreateResponse: 151,
  ActionCountersUpdate: 170,
});

export function createMobilePacket(data) {
  const message = encodeMobileMessage({ contentType: 1, uncompressedData: data });
  const packet = new Uint8Array(message.length + 1);
  packet[0] = MOBILE_DATA_OPCODE;
  packet.set(message, 1);
  return packet.buffer;
}

export function createLoginPacket({ token, realm, versionString }) {
  if (typeof token !== 'string' || !token) {
    throw new TypeError('A nonempty account token is required.');
  }
  if (typeof versionString !== 'string' || !versionString) {
    throw new TypeError('A client version is required.');
  }
  return createMobilePacket({
    type: MobileMessageType.LoginRequest,
    loginRequestField: {
      device: { height: 0, width: 0, platform: 5, version: versionString },
      realm,
      tokens: { auth: token },
      clientIp: '',
    },
  });
}

export function createTimedEventPacket(eventId = 'hourlyBonus') {
  return createMobilePacket({
    type: MobileMessageType.ActivateTimedEventRequest,
    activateTimedEventRequestField: { eventId },
  });
}

export function createSoftPurchasePacket(purchaseId) {
  if (typeof purchaseId !== 'string' || !purchaseId) {
    throw new TypeError('purchaseId is required.');
  }
  return createMobilePacket({
    type: MobileMessageType.SoftPurchaseRequest,
    softPurchaseRequestField: { purchaseId },
  });
}

export function createUpdateUserSettingsPacket(userSettingsUpdates) {
  if (!Array.isArray(userSettingsUpdates) || !userSettingsUpdates.length) {
    throw new TypeError('userSettingsUpdates must be a non-empty array.');
  }
  return createMobilePacket({
    type: MobileMessageType.UpdateUserSettingsRequest,
    updateUserSettingsRequestField: { userSettingsUpdates },
  });
}

export function createSkinSelectPacket(productId) {
  if (typeof productId !== 'string' || !productId) {
    throw new TypeError('productId is required.');
  }
  return createUpdateUserSettingsPacket([
    { key: 1, type: 1, valueString: productId },
  ]);
}

export function createActivateBoostPacket(productId) {
  if (typeof productId !== 'string' || !productId) {
    throw new TypeError('productId is required.');
  }
  return createMobilePacket({
    type: MobileMessageType.ActivateBoostRequest,
    activateBoostRequestField: { productId },
  });
}

export function createLeaguesInfoPacket(leagueRequestType = 1) {
  return createMobilePacket({
    type: MobileMessageType.UserLeaguesInfoRequest,
    userLeaguesInfoRequestField: { leagueRequestType },
  });
}

const disconnectReasons = [
  'Unknown error',
  'Incompatible client',
  'Packet not authorized',
  'Login elsewhere',
  'Server offline',
  'User banned',
  'Ping error',
  'Unknown game type',
  'Too many operations',
  'Unreachable realm',
  'User deleted',
  'Not authorized by realm',
  'Bad request',
  'Reset by peer',
  'Invalid token',
  'Expired token',
  'State transfer error',
];

export function describeDisconnectReason(reason) {
  return `${disconnectReasons[reason] || 'Unknown error'} (${reason})`;
}
