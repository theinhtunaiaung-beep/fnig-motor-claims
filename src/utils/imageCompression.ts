import { UploadedPhoto } from "../types/claims";

const MAX_DIMENSION = 1024;
const JPEG_QUALITY = 0.78;

export function isImageFile(file: File): boolean {
  if (file.type && file.type.startsWith("image/")) {
    return true;
  }
  return /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
}

export function compressImageFile(file: File): Promise<UploadedPhoto> {
  return new Promise((resolve, reject) => {
    if (!isImageFile(file)) {
      reject(new Error(`Unsupported file type: ${file.name}`));
      return;
    }

    const reader = new FileReader();

    reader.onerror = () => {
      reject(new Error(`Failed to read file: ${file.name}`));
    };

    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== "string") {
        reject(new Error(`Invalid FileReader output for ${file.name}`));
        return;
      }

      const img = new Image();
      img.onerror = () => {
        reject(new Error(`Could not decode image: ${file.name}`));
      };

      img.onload = () => {
        try {
          let targetW = img.naturalWidth || img.width;
          let targetH = img.naturalHeight || img.height;

          if (targetW <= 0 || targetH <= 0) {
            reject(new Error(`Invalid image dimensions: ${file.name}`));
            return;
          }

          if (targetW > MAX_DIMENSION || targetH > MAX_DIMENSION) {
            if (targetW >= targetH) {
              targetH = Math.round((targetH * MAX_DIMENSION) / targetW);
              targetW = MAX_DIMENSION;
            } else {
              targetW = Math.round((targetW * MAX_DIMENSION) / targetH);
              targetH = MAX_DIMENSION;
            }
          }

          const canvas = document.createElement("canvas");
          canvas.width = targetW;
          canvas.height = targetH;

          const ctx = canvas.getContext("2d");
          if (!ctx) {
            reject(new Error("HTML5 Canvas 2D context unavailable"));
            return;
          }

          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);

          const compressedDataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
          const base64Part = compressedDataUrl.split(",")[1] || "";
          const compressedBytes = Math.ceil((base64Part.length * 3) / 4);

          resolve({
            id: `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            name: file.name,
            dataUrl: compressedDataUrl,
            originalSizeKB: Math.max(1, Math.round(file.size / 1024)),
            compressedSizeKB: Math.max(1, Math.round(compressedBytes / 1024)),
            width: targetW,
            height: targetH,
            angleNote: "",
          });
        } catch (err) {
          reject(err);
        }
      };

      img.src = result;
    };

    reader.readAsDataURL(file);
  });
}
