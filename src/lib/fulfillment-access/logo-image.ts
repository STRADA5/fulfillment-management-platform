import sharp from "sharp";
import { MAX_LOGO_BYTES } from "./branding-contracts";

/** Decode/re-encode raster logos. SVG, animation and embedded metadata never reach storage. */
export async function normalizeClientLogo(bytes: Uint8Array, mime: string): Promise<Uint8Array> {
  if (!bytes.byteLength || bytes.byteLength > MAX_LOGO_BYTES || !["image/png", "image/jpeg", "image/webp"].includes(mime)) throw new Error("Unsupported client logo.");
  const png = bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((v,i) => bytes[i] === v);
  const jpeg = bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = bytes.length >= 12 && String.fromCharCode(...bytes.slice(0,4)) === "RIFF" && String.fromCharCode(...bytes.slice(8,12)) === "WEBP";
  if (!(mime === "image/png" ? png : mime === "image/jpeg" ? jpeg : webp)) throw new Error("Invalid client logo signature.");
  const image = sharp(bytes, { limitInputPixels: 16000000, failOn: "warning" });
  const meta = await image.metadata();
  const formats: Record<string, string> = { "image/png": "png", "image/jpeg": "jpeg", "image/webp": "webp" };
  const expected = formats[mime];
  if (meta.format !== expected || !meta.width || !meta.height || (meta.pages ?? 1) !== 1) throw new Error("Invalid client logo.");
  const output = await image.rotate().resize({ width: 1024, height: 1024, fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
  if (!output.byteLength || output.byteLength > MAX_LOGO_BYTES) throw new Error("Client logo is too large.");
  return output;
}
