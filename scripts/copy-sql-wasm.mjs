/**
 * Copy the sql.js browser WebAssembly binary into public/wasm so the
 * field-to-finish GeoPackage reader can fetch it on demand.
 *
 * sql.js is MIT licensed. The browser build (`sql-wasm-browser.js`) requests
 * `sql-wasm-browser.wasm` through its locateFile hook. Keeping the binary in
 * public avoids putting ~672 KB of WebAssembly into the JavaScript bundle and
 * lets the browser cache it as a static asset.
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const source = join(root, 'node_modules', 'sql.js', 'dist', 'sql-wasm-browser.wasm')
const targetDir = join(root, 'public', 'wasm')
const target = join(targetDir, 'sql-wasm-browser.wasm')

if (!existsSync(source)) {
  console.error(`[copy-sql-wasm] Missing ${source}. Run npm install first.`)
  process.exit(1)
}

mkdirSync(targetDir, { recursive: true })
copyFileSync(source, target)
const sizeKb = Math.round(statSync(target).size / 1024)
console.log(`[copy-sql-wasm] Copied sql-wasm-browser.wasm (${sizeKb} KB) to public/wasm/`)
