import type { Area } from "react-easy-crop";

const MAX_OUTPUT_PX = 1024;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", () =>
      reject(new Error("Could not load image for cropping")),
    );
    image.crossOrigin = "anonymous";
    image.src = src;
  });
}

export async function getCroppedImageBlob(
  imageSrc: string,
  pixelCrop: Area,
  mimeType: "image/png" | "image/jpeg" = "image/png",
): Promise<Blob> {
  const image = await loadImage(imageSrc);
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not crop image");
  }

  const sourceW = Math.max(1, pixelCrop.width);
  const sourceH = Math.max(1, pixelCrop.height);
  const scale = Math.min(1, MAX_OUTPUT_PX / Math.max(sourceW, sourceH));
  canvas.width = Math.max(1, Math.round(sourceW * scale));
  canvas.height = Math.max(1, Math.round(sourceH * scale));

  if (mimeType === "image/jpeg") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, mimeType, 0.92);
  });
  if (!blob) {
    throw new Error("Could not encode cropped logo");
  }
  return blob;
}

export async function getCroppedLogoFile(
  imageSrc: string,
  pixelCrop: Area,
  mimeType: "image/png" | "image/jpeg",
): Promise<File> {
  const blob = await getCroppedImageBlob(imageSrc, pixelCrop, mimeType);
  const ext = mimeType === "image/png" ? "png" : "jpg";
  return new File([blob], `company-logo.${ext}`, { type: mimeType });
}
