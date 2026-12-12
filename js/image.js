// APP FILE: turn a picked photo/screenshot into a small JPEG (base64, no data: prefix) to send to
// the server. Shrinking first keeps uploads fast on cell signal and under the server's size limit.
export async function imageToJpegBase64(file, maxSide = 1600, quality = 0.82) {
  if (!file || !/^image\//.test(file.type || 'image/')) throw new Error('Pick a picture (a screenshot works best).');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Couldn’t open that picture. Try a screenshot instead.'));
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality).split(',')[1];
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Zoomed bands from the lower part of the picture (as [top, bottom] fractions of its height). Scorecards put
// the hole-by-hole rows low on the screen, and a small vision model reads digits far better when they fill
// more of the picture. The bands overlap on purpose, so at least one holds whole rows whatever the layout.
// Sent along with the full picture; the server only uses them when the first read doesn't add up.
export async function imageCrops(file, bands = [[0.5, 1], [0.62, 0.92], [0.7, 0.95]], maxSide = 1600, quality = 0.82) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale);
    return bands.map(([top, bottom]) => {
      const sy = Math.round(img.naturalHeight * top);
      const sh = Math.max(1, Math.round(img.naturalHeight * bottom) - sy);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = Math.max(1, Math.round(sh * scale));
      canvas.getContext('2d').drawImage(img, 0, sy, img.naturalWidth, sh, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', quality).split(',')[1];
    });
  } catch {
    return []; // crops are a bonus; the full picture still works
  } finally {
    URL.revokeObjectURL(url);
  }
}
