/** Little-endian binary writer for Agar.io protocol v23 packets. */
export default class BufferWriter {
  constructor(size = 128) {
    this.arrayBuffer = new ArrayBuffer(size);
    this.dataView = new DataView(this.arrayBuffer);
    this.index = 0;
    this.maxIndex = size;
  }

  ensureCapacity(size) {
    const required = this.index + size;
    if (required <= this.maxIndex) return;
    const next = new ArrayBuffer(Math.max(required, this.maxIndex * 2, 128));
    new Uint8Array(next).set(new Uint8Array(this.arrayBuffer));
    this.arrayBuffer = next;
    this.dataView = new DataView(next);
    this.maxIndex = next.byteLength;
  }

  static encodeUtf8(value) {
    return unescape(encodeURIComponent(String(value ?? '')));
  }

  writeUint8(value) {
    this.ensureCapacity(1);
    this.dataView.setUint8(this.index, value);
    this.index += 1;
  }

  writeInt8(value) {
    this.ensureCapacity(1);
    this.dataView.setInt8(this.index, value);
    this.index += 1;
  }

  writeUint16(value) {
    this.ensureCapacity(2);
    this.dataView.setUint16(this.index, value, true);
    this.index += 2;
  }

  writeInt16(value) {
    this.ensureCapacity(2);
    this.dataView.setInt16(this.index, value, true);
    this.index += 2;
  }

  writeUint32(value) {
    this.ensureCapacity(4);
    this.dataView.setUint32(this.index, value, true);
    this.index += 4;
  }

  writeInt32(value) {
    this.ensureCapacity(4);
    this.dataView.setInt32(this.index, value, true);
    this.index += 4;
  }

  writeFloat32(value) {
    this.ensureCapacity(4);
    this.dataView.setFloat32(this.index, value, true);
    this.index += 4;
  }

  writeFloat64(value) {
    this.ensureCapacity(8);
    this.dataView.setFloat64(this.index, value, true);
    this.index += 8;
  }

  writeStringUTF8(byteString) {
    for (let i = 0; i < byteString.length; i++) {
      this.writeUint8(byteString.charCodeAt(i));
    }
    this.writeUint8(0);
  }

  writeUtf8String(value) {
    this.writeStringUTF8(BufferWriter.encodeUtf8(value));
  }

  reset() {
    this.index = 0;
  }

  get buffer() {
    return this.arrayBuffer.slice(0, this.index);
  }
}
