import { Field } from 'o1js';

/**
 * Encodes a short ASCII tag as a field element (big-endian bytes). Used to
 * domain-separate signed messages. Tags must stay well below the field size,
 * which 31 bytes always does.
 */
export function domainTag(tag: string): Field {
  const bytes = new TextEncoder().encode(tag);
  if (bytes.length === 0 || bytes.length > 31) {
    throw new RangeError(`domain tag must be 1-31 bytes, got ${bytes.length}`);
  }
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return Field(value);
}
