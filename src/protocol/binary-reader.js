import { decompressBlockInto } from 'lz4-lite';

/** Little-endian binary reader with UTF-8/UTF-16 strings and LZ4 block decompression. */
export default class BufferReader {
  constructor(buffer) {
    this.dataView = ArrayBuffer.isView(buffer)
      ? new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      : new DataView(buffer);
    this.index = 0;
    this.maxIndex = this.dataView.byteLength;
  }

  static decodeUtf8(byteString) {
    try {
      return decodeURIComponent(escape(byteString));
    } catch {
      return byteString;
    }
  }

  getUint8() {
    const value = this.dataView.getUint8(this.index);
    this.index += 1;
    return value;
  }

  getInt8() {
    const value = this.dataView.getInt8(this.index);
    this.index += 1;
    return value;
  }

  getUint16() {
    const value = this.dataView.getUint16(this.index, true);
    this.index += 2;
    return value;
  }

  getInt16() {
    const value = this.dataView.getInt16(this.index, true);
    this.index += 2;
    return value;
  }

  getUint32() {
    const value = this.dataView.getUint32(this.index, true);
    this.index += 4;
    return value;
  }

  getInt32() {
    const value = this.dataView.getInt32(this.index, true);
    this.index += 4;
    return value;
  }

  getFloat32() {
    const value = this.dataView.getFloat32(this.index, true);
    this.index += 4;
    return value;
  }

  getFloat64() {
    const value = this.dataView.getFloat64(this.index, true);
    this.index += 8;
    return value;
  }

  readUTF8string() {
    let value = '';
    while (!this.endOfBuffer) {
      const byte = this.getUint8();
      if (byte === 0) break;
      value += String.fromCharCode(byte);
    }
    return value;
  }

  readDecodedUtf8String() {
    return BufferReader.decodeUtf8(this.readUTF8string());
  }

  readUTF16string() {
    let value = '';
    while (!this.endOfBuffer) {
      const code = this.getUint16();
      if (code === 0) break;
      value += String.fromCharCode(code);
    }
    return value;
  }

  readRemainingBytes() {
    const bytes = new Uint8Array(
      this.dataView.buffer,
      this.dataView.byteOffset + this.index,
      this.maxIndex - this.index,
    );
    this.index = this.maxIndex;
    return bytes;
  }

  decompressMessage() {
    const expectedSize = this.getUint32();
    const source = this.readRemainingBytes();
    const output = new Uint8Array(expectedSize);
    const decodedSize = decompressBlockInto(source, 0, source.length, output, 0);
    if (decodedSize !== expectedSize) {
      throw new Error('Invalid LZ4 packet length.');
    }
    this.dataView = new DataView(output.buffer);
    this.index = 0;
    this.maxIndex = expectedSize;
  }

  get endOfBuffer() {
    return this.index >= this.maxIndex;
  }
}
