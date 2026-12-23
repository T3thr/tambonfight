import { Texture } from "pixi.js";

interface Outline {
  /** The size the image is drawn at, in pixels of the new texture. */
  width: number;
  height: number;
  /** Room left around it for the outline. */
  pad: number;
  /** How far the outline grows. A thin shape needs steps in between, or a gap opens between it and its outline. */
  reaches: readonly number[];
}

export const imageOf = (texture: Texture) => texture.source.resource as CanvasImageSource;

/** The image's own shape filled in white and grown, so the art pack needs no extra files. */
export function silhouette(image: CanvasImageSource, { height, pad, reaches, width }: Outline): Texture {
  return paint(width + 2 * pad, height + 2 * pad, (context) => {
    for (const reach of reaches) {
      // Two pixels apart at the most, or a pointed shape gets a scalloped edge.
      const steps = Math.max(24, Math.ceil(Math.PI * reach));
      for (let i = 0; i < steps; i++) {
        const angle = (i / steps) * 2 * Math.PI;
        context.drawImage(image, pad + Math.cos(angle) * reach, pad + Math.sin(angle) * reach, width, height);
      }
    }
    context.globalCompositeOperation = "source-in";
    context.fillStyle = "#FFFFFF";
    context.fillRect(0, 0, context.canvas.width, context.canvas.height);
  });
}

/** A texture drawn by code, at sizes that shrink without crawling. */
export function paint(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): Texture {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  draw(canvas.getContext("2d")!);
  const texture = Texture.from(canvas);
  texture.source.autoGenerateMipmaps = true;
  return texture;
}
