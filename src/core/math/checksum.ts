/** 32-bit FNV-1a over plain data. */
export const FNV_OFFSET = 0x811c9dc5;

const scratch = new DataView(new ArrayBuffer(8));

export function hashByte(hash: number, byte: number): number {
  return Math.imul(hash ^ byte, 0x01000193) >>> 0;
}

function hashNumber(hash: number, value: number): number {
  if (!Number.isFinite(value)) throw new RangeError(`Cannot checksum ${value}: the simulation state is corrupt`);
  // Adding 0 folds -0 into 0. The byte order is fixed, whatever the host uses.
  scratch.setFloat64(0, value + 0, true);
  for (let i = 0; i < 8; i++) hash = hashByte(hash, scratch.getUint8(i));
  return hash;
}

/**
 * Hash every value reachable in a tree of plain objects, arrays and primitives, so a field added to the
 * simulation state later is covered without anyone remembering to list it here.
 */
export function checksum(value: unknown, hash = FNV_OFFSET): number {
  switch (typeof value) {
    case "number":
      return hashNumber(hash, value);
    case "string":
      hash = hashNumber(hash, value.length);
      for (let i = 0; i < value.length; i++) {
        const unit = value.charCodeAt(i); // NOSONAR S7758: hashes UTF-16 units; a code point would not fit in two bytes
        hash = hashByte(hashByte(hash, unit & 0xff), unit >>> 8);
      }
      return hash;
    case "boolean":
      return hashByte(hash, value ? 1 : 0);
    case "undefined":
      return hashByte(hash, 2);
    case "object":
      return value === null ? hashByte(hash, 3) : hashObject(value, hash);
    default:
      throw new TypeError(`Cannot checksum a ${typeof value}`);
  }
}

function hashObject(value: object, hash: number): number {
  if (!Array.isArray(value)) {
    // A Map or Set has no own values, so it would hash as [] and hide whatever it holds.
    const proto: unknown = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) throw new TypeError("Cannot checksum a non-plain object");
  }
  // Names count too: with optional fields, { isTaunt: true } and { consumeOnHit: true } would otherwise be equal.
  const items: unknown[] = Array.isArray(value) ? value : Object.entries(value).flat();
  hash = hashNumber(hash, items.length);
  for (const item of items) hash = checksum(item, hash);
  return hash;
}
