#!/usr/bin/env node
/**
 * generate-android-icons.mjs — METARDU launcher + splash icons for Android.
 *
 * The Capacitor template ships a default robot adaptive icon; the previous
 * setup only copied web icons over the legacy densities, so API 26+
 * launchers showed the generic robot (reported on-device 2026-12-10).
 * This generator builds the full set from public/icons/icon-512.png:
 *   - legacy mipmap ic_launcher / ic_launcher_round per density
 *   - adaptive ic_launcher_foreground (logo at 66% on transparent, so the
 *     launcher mask never crops it) over the brand background color
 *   - splash screens (port + land) with the logo centered on brand dark
 *
 * Run: npm run mobile:icons   (after `npx cap add android` if android/
 * was regenerated). Outputs land in the gitignored android/ tree.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'

const ROOT = process.cwd()
const SOURCE = join(ROOT, 'public', 'icons', 'icon-512.png')
const RES = join(ROOT, 'android', 'app', 'src', 'main', 'res')
const BRAND_BG = '#121314'

if (!existsSync(SOURCE)) {
  console.error(`[icons] source logo missing: ${SOURCE}`)
  process.exit(1)
}
if (!existsSync(RES)) {
  console.error('[icons] android/ missing — run `npx cap add android` first.')
  process.exit(1)
}

const source = sharp(SOURCE)
const logoBuffer = await source.clone().png().toBuffer()

const densities = [
  ['mdpi', 48],
  ['hdpi', 72],
  ['xhdpi', 96],
  ['xxhdpi', 144],
  ['xxxhdpi', 192],
]

for (const [density, size] of densities) {
  const dir = join(RES, `mipmap-${density}`)
  mkdirSync(dir, { recursive: true })

  // Legacy + round: full-bleed source art.
  const resized = await sharp(logoBuffer).resize(size, size).png().toBuffer()
  writeFileSync(join(dir, 'ic_launcher.png'), resized)
  writeFileSync(join(dir, 'ic_launcher_round.png'), resized)

  // Adaptive foreground: 108dp canvas, logo scaled into the 66% safe zone.
  const canvas = Math.round(size * 2.25)
  const inner = Math.round(canvas * 0.66)
  const innerBuffer = await sharp(logoBuffer).resize(inner, inner).png().toBuffer()
  const foreground = await sharp({
    create: { width: canvas, height: canvas, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .composite([{ input: innerBuffer, gravity: 'centre' }])
    .png()
    .toBuffer()
  writeFileSync(join(dir, 'ic_launcher_foreground.png'), foreground)
  console.log(`[icons] mipmap-${density}: launcher + round + foreground`)
}

// Brand background behind the adaptive foreground artwork.
const valuesDir = join(RES, 'values')
mkdirSync(valuesDir, { recursive: true })
writeFileSync(
  join(valuesDir, 'ic_launcher_background.xml'),
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BRAND_BG}</color>\n</resources>\n`,
)
console.log(`[icons] ic_launcher_background = ${BRAND_BG}`)

// Splash screens: logo centered at 35% of the short edge on brand dark.
const splashSizes = [
  ['mdpi', 320, 480],
  ['hdpi', 480, 800],
  ['xhdpi', 720, 1280],
  ['xxhdpi', 960, 1600],
  ['xxxhdpi', 1280, 1920],
]
for (const [density, w, h] of splashSizes) {
  for (const [orientation, width, height] of [['port', w, h], ['land', h, w]]) {
    const dir = join(RES, `drawable-${orientation}-${density}`)
    mkdirSync(dir, { recursive: true })
    const logoSize = Math.round(Math.min(width, height) * 0.35)
    const innerBuffer = await sharp(logoBuffer).resize(logoSize, logoSize).png().toBuffer()
    const splash = await sharp({
      create: { width, height, channels: 4, background: BRAND_BG },
    })
      .composite([{ input: innerBuffer, gravity: 'centre' }])
      .png()
      .toBuffer()
    writeFileSync(join(dir, 'splash.png'), splash)
  }
  console.log(`[icons] splash ${density}`)
}

console.log('[icons] done — rebuild with `npm run mobile:build` (debug) or `npm run mobile:bundle` (release).')
