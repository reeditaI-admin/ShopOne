import * as pdfjsLib from "pdfjs-dist";
import pdfjsWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export interface LoadedPlanImage {
  name: string;
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
}

export async function loadFloorPlanFile(file: File): Promise<LoadedPlanImage> {
  const lower = file.name.toLowerCase();
  const isPdf = file.type === "application/pdf" || lower.endsWith(".pdf");

  if (isPdf) {
    return renderPdfFirstPage(file);
  }

  if (!file.type.startsWith("image/") && !/\.(png|jpe?g|webp)$/i.test(lower)) {
    throw new Error("Unsupported file type. Please upload a JPG, PNG, WebP, or PDF floor plan.");
  }

  const dataUrl = await readFileAsDataUrl(file);
  const dims = await loadImageDimensions(dataUrl);
  // Downscale very large images to keep Gemini uploads and localStorage fast
  const maxDim = 2200;
  if (dims.width > maxDim || dims.height > maxDim) {
    const scale = maxDim / Math.max(dims.width, dims.height);
    const w = Math.round(dims.width * scale);
    const h = Math.round(dims.height * scale);
    const resized = await resizeDataUrl(dataUrl, w, h, "image/jpeg", 0.9);
    return {
      name: file.name,
      dataUrl: resized,
      mimeType: "image/jpeg",
      width: w,
      height: h,
    };
  }

  return {
    name: file.name,
    dataUrl,
    mimeType: file.type || "image/png",
    width: dims.width,
    height: dims.height,
  };
}

async function renderPdfFirstPage(file: File): Promise<LoadedPlanImage> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
  const pdf = await loadingTask.promise;
  const page = await pdf.getPage(1);

  const baseViewport = page.getViewport({ scale: 1 });
  const maxPx = 2000;
  const targetScale = Math.min(2.5, maxPx / Math.max(baseViewport.width, baseViewport.height));
  const viewport = page.getViewport({ scale: targetScale });

  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize canvas to render PDF floor plan.");
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    viewport,
    canvas,
  }).promise;

  const dataUrl = canvas.toDataURL("image/png");
  return {
    name: file.name,
    dataUrl,
    mimeType: "image/png",
    width: canvas.width,
    height: canvas.height,
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Could not read file contents."));
    };
    reader.onerror = () => reject(new Error("Failed to read uploaded file."));
    reader.readAsDataURL(file);
  });
}

function loadImageDimensions(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error("Could not decode uploaded image."));
    img.src = src;
  });
}

function resizeDataUrl(
  src: string,
  width: number,
  height: number,
  mimeType: string,
  quality: number
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas unavailable for resizing."));
        return;
      }
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL(mimeType, quality));
    };
    img.onerror = () => reject(new Error("Image resize failed."));
    img.src = src;
  });
}
