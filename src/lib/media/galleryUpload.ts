/** Keep existing album order and avoid uploading duplicate converted images. */
export async function uploadGalleryImages(
  images: readonly { dataUrl: string }[],
  existing: readonly string[],
  upload: (dataUrl: string) => Promise<string>
): Promise<string[]> {
  const known = new Set(existing);
  const pending = [...new Set(images.map(image => image.dataUrl))].filter(src => !known.has(src));
  const added: string[] = [];
  for (let i = 0; i < pending.length; i += 2) {
    const urls = await Promise.all(pending.slice(i, i + 2).map(src => upload(src)));
    for (const url of urls) {
      if (known.has(url)) continue;
      known.add(url);
      added.push(url);
    }
  }
  return added;
}
