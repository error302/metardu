import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { ESLint } from 'eslint'
import { lintFilesInBatches } from './lint-batches.mjs'

const files = readFileSync(0, 'utf8')
  .split(/\r?\n/)
  .map((file) => file.trim())
  // Match the whole-repository lint inventory: archived documentation examples
  // and vendored agent skills are not product sources.
  .filter((file) => file && !/^(?:\.claude|docs)\//.test(file))

if (files.length === 0) process.exit(0)

// Broad integrations are the exceptional case where a changed-only inventory
// is slower and less reliable than the proven full gate. Cover every changed
// file plus the rest of the repository rather than weakening or skipping lint.
if (files.length > 500) {
  console.error(`[lint-changed] ${files.length} changed product files; running the full repository lint gate.`)
  const result = spawnSync(process.execPath, ['scripts/lint-ratchets.mjs'], {
    cwd: process.cwd(), stdio: 'inherit', windowsHide: true,
  })
  process.exit(result.status ?? 1)
}

try {
  // A mainline integration can legitimately change thousands of files. Use
  // the same bounded child-process runner as the whole-repository gate so
  // TypeScript programs and lint results do not exhaust one Node process.
  const results = await lintFilesInBatches(files, {
    // Broad API merges can type-check more slowly than the whole-repository
    // default three-minute worker budget. Keep bounded batches, not a false fail.
    timeoutMs: 600_000,
    onBatch: ({ batch, batches, completed, total, maxRssKb }) => console.error(
      `[lint-changed] batch ${batch}/${batches}: ${completed}/${total} files; peak worker RSS ${Math.ceil(maxRssKb / 1024)} MiB`,
    ),
  })
  const eslint = new ESLint()
  const formatter = await eslint.loadFormatter('stylish')
  const output = formatter.format(results)
  if (output) process.stdout.write(output)
  process.exitCode = results.some((result) => result.errorCount > 0) ? 1 : 0
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}
