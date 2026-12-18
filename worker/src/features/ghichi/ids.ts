// Ids: UUIDv7 (time-ordered, change_log sorts by id) and 4-character short codes for transactions.

let lastMs = -1
let seq = 0

/**
 * RFC 9562 UUIDv7 from the given epoch ms and crypto randomness. Within one millisecond the 12-bit rand_a field
 * is a counter (RFC 9562 method 1), so ids from one isolate sort in creation order (change_log sorts by id).
 */
export function uuidv7(now: number = Date.now()): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  // Past 4096 ids in one ms the counter restarts and ordering within that ms is lost (never reached here).
  if (now === lastMs && seq < 0xfff) seq++
  else seq = (bytes[6] ?? 0) & 0x07 // random start leaves room to count up
  lastMs = now
  let ms = now
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ms % 256
    ms = Math.floor(ms / 256)
  }
  bytes[6] = 0x70 | (seq >> 8)
  bytes[7] = seq & 0xff
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

// 32 symbols without O, I, 0, 1 (read aloud and typed back: "/sua K7QX 70k"); 256 % 32 = 0 keeps it uniform.
export const SHORT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function shortCode(): string {
  const bytes = new Uint8Array(4)
  crypto.getRandomValues(bytes)
  return [...bytes].map((b) => SHORT_CODE_ALPHABET[b % SHORT_CODE_ALPHABET.length]).join('')
}
