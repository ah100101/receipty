export async function readImage(file: File) {
  if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("The image could not be opened."));
    reader.readAsDataURL(file);
  });
}
