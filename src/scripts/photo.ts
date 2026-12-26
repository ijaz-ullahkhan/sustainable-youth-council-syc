// Makes a photo small before it is sent, which also removes hidden data such as the place it was taken.
const WIDTH = 480, HEIGHT = 600, TARGET = 120 * 1024;

async function decode(file: Blob): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try { await img.decode(); } finally { URL.revokeObjectURL(img.src); }
  return img;
}
export async function shrink(file: Blob): Promise<Blob | null> {
  try {
    const img = await decode(file);
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const scale = Math.max(WIDTH / img.naturalWidth, HEIGHT / img.naturalHeight);
    const w = img.naturalWidth * scale, h = img.naturalHeight * scale;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, WIDTH, HEIGHT);
    // Centred across, but nearer the top, where faces usually are.
    c.drawImage(img, (WIDTH - w) / 2, (HEIGHT - h) * 0.25, w, h);
    let blob: Blob | null = null;
    for (const quality of [0.82, 0.7, 0.55, 0.4]) {
      blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
      if (blob && blob.size <= TARGET) break;
    }
    return blob;
  } catch {
    return null;
  }
}
