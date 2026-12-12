/**
 * Cadastral reconciliation scan benchmark (directive §15).
 *
 * Measures `runCadastralReconciliation` through its public API on:
 *   - the small fixture (12 lots + 2 extra source representations), and
 *   - the scalable fixture at 5000 lots.
 *
 * The fixtures are deterministic (no Math.random, clock or host input), so
 * repeated runs on the same machine are comparable. Elapsed time is reported
 * as min / median / max over several runs after one warm-up run.
 *
 * Run: npx tsx scripts/benchmark_cadastral_reconciliation.ts
 * Optional: npx tsx scripts/benchmark_cadastral_reconciliation.ts 5000 7
 *           (sizes are space-separated; runs default to 5)
 *
 * This script only imports the reconciliation module's public API and its
 * fixtures; it never edits or reaches into detector internals.
 */

import { cpus, platform, release, arch } from 'node:os'
import { performance } from 'node:perf_hooks'
import {
  buildScalableCadastralFixture,
  buildSmallCadastralFixture,
} from '../src/lib/cadastral/reconciliation/fixtures'
import { runCadastralReconciliation } from '../src/lib/cadastral/reconciliation/scan'

interface Measurement {
  label: string
  records: number
  runs: number
  minMs: number
  medianMs: number
  maxMs: number
  issues: number
  notEvaluated: number
}

function measure(label: string, records: ReturnType<typeof buildSmallCadastralFixture>['records'], runs: number): Measurement {
  // One warm-up run so JIT compilation does not inflate the first sample.
  runCadastralReconciliation({ records, scopeByBlock: true })

  const samples: number[] = []
  let scan = runCadastralReconciliation({ records, scopeByBlock: true })
  for (let i = 0; i < runs; i++) {
    const started = performance.now()
    scan = runCadastralReconciliation({ records, scopeByBlock: true })
    samples.push(performance.now() - started)
  }

  samples.sort((a, b) => a - b)
  const median = samples.length % 2 === 0
    ? (samples[samples.length / 2 - 1] + samples[samples.length / 2]) / 2
    : samples[Math.floor(samples.length / 2)]

  return {
    label,
    records: records.length,
    runs,
    minMs: samples[0],
    medianMs: median,
    maxMs: samples[samples.length - 1],
    issues: scan.issues.length,
    notEvaluated: scan.notEvaluated.length,
  }
}

function print(measurement: Measurement): void {
  const fixed = (value: number) => `${value.toFixed(1)} ms`
  console.log(
    `${measurement.label.padEnd(28)} records=${String(measurement.records).padStart(5)} ` +
    `runs=${measurement.runs} min=${fixed(measurement.minMs)} ` +
    `median=${fixed(measurement.medianMs)} max=${fixed(measurement.maxMs)} ` +
    `issues=${measurement.issues} notEvaluated=${measurement.notEvaluated}`,
  )
}

const args = process.argv.slice(2).map(value => Number.parseInt(value, 10)).filter(value => Number.isFinite(value) && value > 0)
const sizes = args.length > 0 ? args : [5000]
const runs = Number.parseInt(process.env.BENCHMARK_RUNS ?? '5', 10)

console.log('Cadastral reconciliation benchmark')
console.log(`node=${process.version} platform=${platform()} ${release()} ${arch()} cpus=${cpus().length}`)
console.log(`runs per dataset=${runs} (one warm-up run excluded)\n`)

const small = buildSmallCadastralFixture()
print(measure('small fixture', small.records, runs))

for (const size of sizes) {
  const fixture = buildScalableCadastralFixture(size)
  print(measure(`${size}-lot grid`, fixture.records, runs))
}
