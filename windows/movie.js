// What a video file says about itself. mp4 and mov files are boxes in boxes; the one called "moov" has all we need, and it is small.

const FROM_1904 = 2082844800; // Seconds between the first day of these files' clock and 1970.

function* boxes(b, at = 0, end = b.length) {
  while (at + 8 <= end) {
    let size = b.readUInt32BE(at), head = 8;
    if (size === 1 && at + 16 <= end) { size = Number(b.readBigUInt64BE(at + 8)); head = 16; } else if (size === 0) size = end - at;
    if (size < head || at + size > end) return; // Damaged or cut off.
    yield { type: b.toString('latin1', at + 4, at + 8), body: b.subarray(at + head, at + size) };
    at += size;
  }
}
const first = (b, type) => { for (const x of boxes(b)) if (x.type === type) return x.body; };
const inside = (b, ...types) => types.reduce((x, t) => x && first(x, t), b);

/** Phones made by Apple also write down the moment with its time zone, which stays right when a clip is edited or sent on. */
function appleDate(moov) {
  const meta = first(moov, 'meta');
  if (!meta) return null;
  const list = first(meta, 'keys') ? meta : meta.subarray(4), keys = first(list, 'keys'), values = first(list, 'ilst'); // Some have 4 more bytes in front.
  if (!keys || !values) return null;
  let n = 0, found = false;
  for (let at = 8, size; !found && at + 8 <= keys.length; at += size) {
    n++; size = keys.readUInt32BE(at);
    if (size < 8) return null;
    found = keys.toString('latin1', at + 8, at + size) === 'com.apple.quicktime.creationdate';
  }
  if (!found) return null;
  for (const x of boxes(values)) {
    if (Buffer.from(x.type, 'latin1').readUInt32BE() !== n) continue;
    const text = first(x.body, 'data')?.toString('utf8', 8), t = Date.parse(text?.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

/** { at, filmed, seconds, width, height, codec } from a "moov" box. at is in milliseconds, or null when the file doesn't say.
    filmed: at is surely when it was filmed. Otherwise it can also be when it was edited or sent. null: no video in it. */
export function readMoov(moov) {
  const head = first(moov, 'mvhd');
  if (!head || head.length < 20) return null;
  const long = head[0] === 1, made = long ? Number(head.readBigUInt64BE(4)) : head.readUInt32BE(4);
  const scale = head.readUInt32BE(long ? 20 : 12), span = long ? Number(head.readBigUInt64BE(24)) : head.readUInt32BE(16);
  const filmed = appleDate(moov);
  let at = filmed ?? (made > FROM_1904 ? (made - FROM_1904) * 1000 : null);
  if (at !== null && (at < Date.UTC(1995, 0) || at > Date.now() + 864e5)) at = null; // A camera whose clock was never set.
  for (const t of boxes(moov)) {
    if (t.type !== 'trak' || inside(t.body, 'mdia', 'hdlr')?.toString('latin1', 8, 12) !== 'vide') continue;
    const k = first(t.body, 'tkhd'), o = k?.[0] === 1 ? 88 : 76;
    if (!k || k.length < o + 8) continue;
    let width = Math.round(k.readUInt32BE(o) / 65536), height = Math.round(k.readUInt32BE(o + 4) / 65536);
    if (k.readInt32BE(o - 36) === 0 && k.readInt32BE(o - 32) !== 0) [width, height] = [height, width]; // Turned a quarter: filmed upright.
    if (!width || !height) continue;
    return { at, filmed: filmed !== null && at !== null, seconds: scale ? span / scale : 0, width, height, codec: inside(t.body, 'mdia', 'minf', 'stbl', 'stsd')?.toString('latin1', 12, 16) ?? '' };
  }
  return null;
}

/** Finds "moov" in an open file without reading the rest, and says what is in it. */
export async function readMovie(file, size) {
  const head = Buffer.alloc(16);
  for (let at = 0; at + 8 <= size;) {
    const { bytesRead } = await file.read(head, 0, 16, at);
    if (bytesRead < 8) return null;
    let length = head.readUInt32BE(0);
    const start = length === 1 ? 16 : 8, type = head.toString('latin1', 4, 8);
    if (length === 1) length = Number(head.readBigUInt64BE(8)); else if (length === 0) length = size - at;
    if (length < start || !/^[\w ©-]{4}$/.test(type)) return null; // Not such a file.
    if (type === 'moov') {
      if (length > 256e6 || at + length > size) return null;
      const b = Buffer.alloc(length - start);
      await file.read(b, 0, b.length, at + start);
      return readMoov(b);
    }
    at += length;
  }
  return null;
}
