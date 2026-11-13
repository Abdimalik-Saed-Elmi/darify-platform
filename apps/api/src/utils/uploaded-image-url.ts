/**
 * The URL a browser can load for an uploaded photograph. With DigitalOcean Spaces configured
 * (every real deployment) uploadFile returns the object's https URL and this changes nothing. With it
 * NOT configured (a demo or a developer's machine: no DO_SPACES_ACCESS_KEY_ID), uploadFile keeps no
 * bytes and returns `fallback://<id>-<file name>`, which no browser can load: every photograph showed
 * as a broken image. For a small web image the file's own bytes are then kept as a data URL instead,
 * so the photograph renders where there is no object store. Anything else keeps the URL it had.
 *
 * Moved unchanged from BuildingController (brief 17) so the unit photographs can use the same
 * function; BuildingController still exports it under the same name.
 */
const DATA_URL_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const DATA_URL_MAX_BYTES = 2 * 1024 * 1024;
export function browserUrlForUploadedImage(fileUrl: string, file: Pick<Express.Multer.File, "mimetype" | "buffer">): string {
  if (!fileUrl.startsWith("fallback://") && !fileUrl.startsWith("local://")) return fileUrl; // demo branch only: the demo's local driver answers local://, which no browser can load either
  const type = (file.mimetype ?? "").toLowerCase();
  if (!DATA_URL_IMAGE_TYPES.has(type)) return fileUrl;
  if (!file.buffer || file.buffer.length === 0 || file.buffer.length > DATA_URL_MAX_BYTES) return fileUrl;
  return `data:${type};base64,${file.buffer.toString("base64")}`;
}
