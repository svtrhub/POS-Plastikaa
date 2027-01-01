export async function compressImageFile(
  file: File,
  maxDimension = 960,
  quality = 0.72
): Promise<{ base64: string; mime: string; sizeBytes: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Format foto tidak didukung.'));
      el.src = objectUrl;
    });

    let { width, height } = img;
    if (width > maxDimension || height > maxDimension) {
      if (width >= height) {
        height = Math.round((height * maxDimension) / width);
        width = maxDimension;
      } else {
        width = Math.round((width * maxDimension) / height);
        height = maxDimension;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas tidak tersedia.');
    // Fill white background so transparent PNGs never turn black in JPEG output
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const compressed = canvas.toDataURL('image/jpeg', quality);
    const rawLen = Math.round(((compressed.length - compressed.indexOf(',') - 1) * 3) / 4);
    return {
      base64: compressed,
      mime: 'image/jpeg',
      sizeBytes: rawLen,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
