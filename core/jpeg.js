// Minimal JPEG inspection for export embedding. Photos are normalized to
// baseline JPEG data URLs at upload time (canvas toDataURL), so the PDF and
// EPS writers can pass the compressed bytes straight through (DCTDecode) —
// they only need the pixel dimensions and channel count from the SOF marker.

// data:image/jpeg;base64,... -> { bytes, w, h, comps } or null.
export function parseJpegDataURL(href) {
  const m = /^data:image\/jpe?g;base64,(.+)$/i.exec(String(href || ''));
  if (!m) return null;
  let bytes;
  try {
    const bin = atob(m[1]);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } catch {
    return null;
  }
  const dim = jpegSize(bytes);
  return dim ? { bytes, ...dim } : null;
}

// Scan JPEG segment markers for the start-of-frame header.
function jpegSize(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) { i += 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    // SOF0..SOF15 except DHT (C4), JPG (C8) and DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps: b[i + 9] };
    }
    i += 2 + len;
  }
  return null;
}
