import protobuf from 'protobufjs';
import bouncerSchema from './schemas/bouncer.js';
import mobileSchema from './schemas/mobile.js';

const bouncerRequestType = protobuf
  .parse(bouncerSchema, { keepCase: true })
  .root.lookupType('Requestdata');
const mobileDataType = protobuf
  .parse(mobileSchema, { keepCase: true })
  .root.lookupType('Data');

function bytesOf(value) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  throw new TypeError('Expected an ArrayBuffer or a binary view.');
}

function encode(type, value) {
  const error = type.verify(value);
  if (error) throw new TypeError(`${type.name}: ${error}`);
  return Uint8Array.from(type.encode(type.create(value)).finish());
}

function decode(type, value) {
  return type.toObject(type.decode(bytesOf(value)), {
    longs: String,
    enums: String,
    bytes: String,
  });
}

export function encodeBouncerRequest({ region, mode, token, friends }) {
  const message = {
    regionInfoField: { region: String(region), gamemode: String(mode) },
  };
  if (friends !== undefined) {
    message.findServerWithFriendsField = { friendFacebookId: friends };
  }
  if (token !== undefined) {
    message.getTokenField = { token };
  }
  return encode(bouncerRequestType, message);
}

export function decodeBouncerRequest(value) {
  return decode(bouncerRequestType, value);
}

export function encodeMobileMessage(value) {
  return encode(mobileDataType, value);
}

export function decodeMobileMessage(value) {
  const message = decode(mobileDataType, value);
  if (!message.uncompressedData) {
    throw new Error(
      `Unsupported mobile protobuf content type: ${message.contentType ?? 'missing'}`,
    );
  }
  return message;
}
