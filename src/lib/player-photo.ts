const jpegPrefix = "data:image/jpeg;base64,";

export const playerPhotoSrc = (photo: string) => jpegPrefix + photo;

export async function preparePlayerPhoto(file: File) {
  if (file.size > 20 * 1024 * 1024) throw new Error("Choose a photo under 20 MB.");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    if (side < 1) throw new Error("Empty image");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(side, 384);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.fillStyle = "#eee6ef";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
      side, side, 0, 0, canvas.width, canvas.height,
    );
    for (const quality of [0.88, 0.7, 0.5]) {
      const jpeg = canvas.toDataURL("image/jpeg", quality);
      if (!jpeg.startsWith(jpegPrefix)) break;
      const encoded = jpeg.slice(jpegPrefix.length);
      if (encoded.length <= 102400) return encoded;
    }
    throw new Error("Portrait too large");
  } catch {
    throw new Error("This photo could not be prepared. Try another photo, such as a JPEG or PNG.");
  } finally {
    URL.revokeObjectURL(url);
  }
}
