// Windows' .ico format: a header, one 16-byte directory entry per picture, then the pictures.
import { Buffer } from 'node:buffer';

const HEADER_LENGTH = 6;
const DIRECTORY_ENTRY_LENGTH = 16;
const BITMAP_HEADER_LENGTH = 40;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** A classic 32-bit picture from RGBA pixels: BGRA rows from the bottom up, then a 1-bit mask for tools without alpha. */
export function buildBitmapPicture({ size, rgbaPixels }) {
  const maskRowLength = Math.ceil(size / 32) * 4;
  const header = Buffer.alloc(BITMAP_HEADER_LENGTH);
  header.writeUInt32LE(BITMAP_HEADER_LENGTH, 0);
  header.writeInt32LE(size, 4);
  // An .ico counts the colour rows and the mask rows together.
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  const colors = Buffer.alloc(size * size * 4);
  const mask = Buffer.alloc(maskRowLength * size);
  for (let y = 0; y < size; y += 1) {
    const rowFromBottom = size - 1 - y;
    for (let x = 0; x < size; x += 1) {
      const [red, green, blue, alpha] = rgbaPixels.subarray((y * size + x) * 4);
      colors.set([blue, green, red, alpha], (rowFromBottom * size + x) * 4);
      if (alpha === 0) mask[rowFromBottom * maskRowLength + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  header.writeUInt32LE(colors.length + mask.length, 20);
  return Buffer.concat([header, colors, mask]);
}

/** `pictures` hold their size and their bytes: a classic bitmap, or a whole PNG file. */
export function buildIcoFile(pictures) {
  const header = Buffer.alloc(HEADER_LENGTH);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pictures.length, 4);
  let nextOffset = HEADER_LENGTH + pictures.length * DIRECTORY_ENTRY_LENGTH;
  const directoryEntries = pictures.map(({ size, bytes }) => {
    const entry = Buffer.alloc(DIRECTORY_ENTRY_LENGTH);
    // One byte per side, so 256 is written as 0.
    entry.writeUInt8(size % 256, 0);
    entry.writeUInt8(size % 256, 1);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(bytes.length, 8);
    entry.writeUInt32LE(nextOffset, 12);
    nextOffset += bytes.length;
    return entry;
  });
  return Buffer.concat([header, ...directoryEntries, ...pictures.map(({ bytes }) => bytes)]);
}

export function readIcoPictures(icoFile) {
  if (icoFile.readUInt32LE(0) !== 0x00010000) throw new Error('This is not an .ico file.');
  return Array.from({ length: icoFile.readUInt16LE(4) }, (_, index) => {
    const entryOffset = HEADER_LENGTH + index * DIRECTORY_ENTRY_LENGTH;
    const pictureOffset = icoFile.readUInt32LE(entryOffset + 12);
    const bytes = icoFile.subarray(pictureOffset, pictureOffset + icoFile.readUInt32LE(entryOffset + 8));
    const isPng = bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE);
    return { size: icoFile.readUInt8(entryOffset) || 256, format: isPng ? 'png' : 'bitmap', bytes };
  });
}
