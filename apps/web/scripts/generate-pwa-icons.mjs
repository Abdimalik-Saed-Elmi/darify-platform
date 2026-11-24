import sharp from "sharp";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
/** SP monogram — icon-only source for favicons / PWA / app icons */
/*
 * DARIFY'S SYMBOL, NOT A CLIENT'S LOGO (18 November 2026). His section 9: "Darify's mark: the
 * sign-in page, the platform console, e-mails from us, THE APP ICON AND FAVICON, the website."
 * Sukaan is one client among many, and its mark was the app icon of the whole product.
 *
 * The SYMBOL rather than the horizontal lockup: darify-horizontal.svg is 286x92, and letterboxed
 * into a square icon the wordmark would be illegible at 16px. public/darify-symbol.svg is the
 * first path of that same file - the mark alone - in a square viewBox, so nothing is redrawn and
 * nothing is invented. sharp rasterises SVG, so the sizes below come from one vector source
 * instead of upscaling a small PNG.
 */
const LOGO = path.join(root, "public", "darify-symbol.svg");
const OUT = path.join(root, "public", "icons");
const APP = path.join(root, "app");
/**
 * White canvas so both navy (#002888) and sky blue (#0078f0) in the
 * monogram stay readable. PWA theme/background colors stay brand navy/sky.
 */
const BG = { r: 255, g: 255, b: 255, alpha: 1 };

if (!fs.existsSync(LOGO)) {
  console.error("Missing source logo:", LOGO);
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(APP, { recursive: true });

async function makeIcon(size, padRatio, dest) {
  const pad = Math.round(size * padRatio);
  const inner = Math.max(1, size - pad * 2);
  const logo = await sharp(LOGO)
    .resize(inner, inner, { fit: "contain", background: BG })
    .png()
    .toBuffer();

  await sharp({
    create: { width: size, height: size, channels: 4, background: BG },
  })
    .composite([{ input: logo, gravity: "centre" }])
    .png()
    .toFile(dest);

  console.log("wrote", path.relative(root, dest), `(${size}x${size})`);
}

const sizes = [72, 96, 128, 144, 152, 192, 384, 512];
for (const s of sizes) {
  await makeIcon(s, 0.08, path.join(OUT, `icon-${s}x${s}.png`));
}

await makeIcon(192, 0.2, path.join(OUT, "icon-192x192-maskable.png"));
await makeIcon(512, 0.2, path.join(OUT, "icon-512x512-maskable.png"));
await makeIcon(180, 0.1, path.join(OUT, "apple-touch-icon.png"));
await makeIcon(32, 0.06, path.join(OUT, "favicon-32x32.png"));
await makeIcon(16, 0.06, path.join(OUT, "favicon-16x16.png"));

// Public root favicons for browsers that request /favicon.ico etc.
await makeIcon(180, 0.1, path.join(root, "public", "apple-touch-icon.png"));
await makeIcon(32, 0.06, path.join(root, "public", "favicon-32x32.png"));
await makeIcon(16, 0.06, path.join(root, "public", "favicon-16x16.png"));
await makeIcon(48, 0.08, path.join(root, "public", "favicon.png"));

// Next.js App Router metadata icons
await makeIcon(192, 0.08, path.join(APP, "icon.png"));
await makeIcon(180, 0.1, path.join(APP, "apple-icon.png"));

// True multi-size ICO (16 + 32)
const png32 = await sharp(path.join(OUT, "favicon-32x32.png")).png().toBuffer();
await sharp(png32).toFile(path.join(root, "public", "favicon.ico"));
await sharp(png32).toFile(path.join(APP, "favicon.ico"));

console.log("PWA icons generated from darify-symbol.svg.");
