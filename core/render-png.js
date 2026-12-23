// PNG export (raster) — rasterizes the document SVG via an offscreen canvas.
// Offered as a convenience alongside the vector formats.
import { docToSVG } from './render-svg.js?v=2.2.10';

export function buildPNG(doc, scale = 2) {
  return new Promise((resolve, reject) => {
    const svg = docToSVG(doc);
    const w = Math.ceil(doc.pageW * scale);
    const h = Math.ceil(doc.pageH * doc.pages.length * scale);
    const blob = new Blob([svg], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png');
      } catch (e) {
        URL.revokeObjectURL(url);
        reject(e);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not rasterize SVG'));
    };
    img.src = url;
  });
}
