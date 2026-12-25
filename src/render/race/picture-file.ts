import settings from "../../../config/replay.json";

const { creditShare } = settings.photo;

export function savePicture(canvas: HTMLCanvasElement, credit: string, fileName: string): Promise<void> {
  const copy = document.createElement("canvas");
  copy.width = canvas.width;
  copy.height = canvas.height;
  const context = copy.getContext("2d");
  if (!context) return Promise.reject(new Error("no drawing surface"));
  context.drawImage(canvas, 0, 0);
  const size = Math.round(copy.height * creditShare);
  context.font = `${size}px sans-serif`;
  context.textAlign = "right";
  context.shadowColor = "rgb(0 0 0 / 0.7)";
  context.shadowBlur = size / 3;
  context.fillStyle = "rgb(255 255 255 / 0.85)";
  context.fillText(credit, copy.width - size, copy.height - size, copy.width - 2 * size);
  return new Promise((resolve, reject) => {
    copy.toBlob((blob) => {
      if (!blob) {
        reject(new Error("no picture"));
        return;
      }
      download(blob, fileName);
      resolve();
    }, "image/png");
  });
}

function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
