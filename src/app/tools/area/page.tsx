'use client';

import { useState } from 'react';
import { ParcelPlanExport } from '@/components/documents/ParcelPlanExport'
import { Download } from 'lucide-react';
import { isSimplePolygonRing } from '@/lib/spatial/simplePolygon'
import { Point2D } from '@/lib/engine/types';
import { PageHeader } from '@/components/shared/PageHeader';
import SolutionStepsRenderer from '@/components/SolutionStepsRenderer';
import type { SolutionStep } from '@/lib/engine/solution/solutionBuilder';
import { coordinateAreaSolution, offsetAreaSolution } from '@/lib/engine/solution/wrappers/area';
import { generatePDF, downloadCSV, toCSV } from '@/lib/export/helpers';
import { useLanguage } from '@/lib/i18n/LanguageContext'

// Built-in PDF fonts lack Greek sigma and Unicode subscript glyphs.
function printableStep(step: SolutionStep) {
  return [step.formula, step.substitution, step.computation, step.result].filter(Boolean).join(' ')
    .replaceAll('Σ', 'sum ').replaceAll('ᵢ₊₁', '[i+1]').replaceAll('ᵢ', '[i]')
    .replaceAll('₀', '[0]').replaceAll('ₙ', '[n]').replaceAll('−', '-') || '—'
}

interface PointInput {
  id: number;
  n: string;
  e: string;
}

export default function AreaCalculator() {
  const { t } = useLanguage()
  const [points, setPoints] = useState<PointInput[]>([
    { id: 1, n: '5000', e: '3000' },
    { id: 2, n: '5234.5678', e: '3156.7890' },
    { id: 3, n: '5100', e: '3400' },
    { id: 4, n: '4800', e: '3200' },
  ]);
  const [method, setMethod] = useState<'coordinate' | 'trapezoidal' | 'simpsons'>('coordinate');
  const [offsets, setOffsets] = useState('10, 15, 18, 22, 20, 16');
  const [interval, setInterval] = useState('20');
  const [job, setJob] = useState('')
  const [grid, setGrid] = useState('')
  const [revision, setRevision] = useState('')
  const [steps, setSteps] = useState<SolutionStep[] | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [solutionTitle, setSolutionTitle] = useState<string | undefined>(undefined);

  const addPoint = () => {
    setSteps(null)
    setPoints([...points, { id: Date.now(), n: '', e: '' }]);
  };

  const removePoint = (id: number) => {
    setSteps(null)
    setPoints(points.filter((p) => p.id !== id));
  };

  const updatePoint = (id: number, field: 'n' | 'e', value: string) => {
    setSteps(null)
    setPoints(points.map((p) => p.id === id ? { ...p, [field]: value } : p));
  };

  const calculate = () => {
    try {
      setCalcError(null);
      setSteps(null);
      if (method === 'coordinate') {
        if (points.some(p => !p.n.trim() || !p.e.trim() || !Number.isFinite(Number(p.n)) || !Number.isFinite(Number(p.e)))) {
          setCalcError('Complete or remove invalid coordinate rows before calculating the parcel.')
          return
        }
        const pts: Point2D[] = points.map(p => ({ northing: Number(p.n), easting: Number(p.e) }))
        if (pts.length >= 3) {
          const last = pts[pts.length - 1]
          const ring = pts[0].easting === last.easting && pts[0].northing === last.northing ? pts.slice(0, -1) : pts
          if (!isSimplePolygonRing(ring)) {
            setCalcError('Check for crossing edges, duplicate vertices or a parcel with no area.')
            return
          }
          const out = coordinateAreaSolution(pts);
          setSteps(out.steps);
          setSolutionTitle(out.solution.title);
        } else {
          setCalcError('Please enter at least 3 valid coordinate points.');
        }
      } else {
        const ord = offsets.split(',').map(s => s.trim() ? Number(s) : NaN);
        if (ord.length < 2 || !ord.every(Number.isFinite)) { setCalcError('Please enter at least 2 valid ordinates.'); return; }
        const int = Number(interval);
        if (!Number.isFinite(int) || int <= 0) { setCalcError('Please enter a valid interval.'); return; }
        const out = offsetAreaSolution({ ordinates: ord, interval: int, method: method === 'trapezoidal' ? 'trapezoidal' : 'simpsons' });
        setSteps(out.steps);
        setSolutionTitle(out.solution.title);
      }
    } catch (err: unknown) {
      setCalcError((err as Error).message || 'An error occurred during calculation.');
      setSteps(null);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <PageHeader
        title={t('tools.area')}
        subtitle={t('tools.areaDesc')}
        reference="Survey Regulations 1994 | Survey Act Cap 299 | RDM 1.1 (2025)"
      />

      <div className="flex gap-4 mb-6 flex-wrap">
        <button onClick={() => { setMethod('coordinate'); setSteps(null); setSolutionTitle(undefined); }} className={`btn ${method === 'coordinate' ? 'btn-primary' : 'btn-secondary'}`}>
          {t('toolUI.coordinateMethod')}
        </button>
        <button onClick={() => { setMethod('trapezoidal'); setSteps(null); setSolutionTitle(undefined); }} className={`btn ${method === 'trapezoidal' ? 'btn-primary' : 'btn-secondary'}`}>
          {t('toolUI.trapezoidal')}
        </button>
        <button onClick={() => { setMethod('simpsons'); setSteps(null); setSolutionTitle(undefined); }} className={`btn ${method === 'simpsons' ? 'btn-primary' : 'btn-secondary'}`}>
          {t('toolUI.simpsonsRule')}
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-8">
        <div className="space-y-6">
          {method === 'coordinate' ? (
            <div className="card">
              <div className="card-header flex justify-between items-center">
                <span className="label">{t('toolUI.polygonCoordinates')}</span>
                <span className="text-xs text-[var(--text-muted)]">{t('toolUI.pointsOrderHint')}</span>
              </div>
              <div className="card-body">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t('toolUI.pt')}</th>
                      <th>{t('common.northing')} (m)</th>
                      <th>{t('common.easting')} (m)</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {points.map((p, i) => (
                      <tr key={p.id}>
                        <td className="text-start font-semibold">{String.fromCharCode(65 + i)}</td>
                        <td><input className="input" value={p.n} onChange={e => updatePoint(p.id, 'n', e.target.value)} onFocus={e => e.target.select()} aria-label={`${t('common.northing')} (m)`} placeholder="e.g. 5000" /></td>
                        <td><input className="input" value={p.e} onChange={e => updatePoint(p.id, 'e', e.target.value)} onFocus={e => e.target.select()} aria-label={`${t('common.easting')} (m)`} placeholder="e.g. 3000" /></td>
                        <td><button onClick={() => removePoint(p.id)} className="text-[var(--error)] p-2 hover:bg-[color-mix(in_srgb,var(--error)_10%,transparent)] rounded">×</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <button onClick={addPoint} className="btn btn-secondary w-full mt-4">{t('toolUI.addPoint')}</button>
              </div>
            </div>
          ) : (
            <div className="card">
              <div className="card-header"><span className="label">{t('toolUI.offsetMethod')}</span></div>
              <div className="card-body space-y-4">
                <div>
                  <label className="label" htmlFor="ordinates-comma-separated-m">{t('toolUI.ordinates')}</label>
                  <input id="ordinates-comma-separated-m" className="input" value={offsets} onChange={e => { setSteps(null); setOffsets(e.target.value) }} placeholder="10, 15, 18, 22, 20, 16" />
                </div>
                <div>
                  <label className="label" htmlFor="interval-m">{t('toolUI.intervalM')}</label>
                  <input id="interval-m" className="input" value={interval} onChange={e => { setSteps(null); setInterval(e.target.value) }} placeholder="20" />
                </div>
              </div>
            </div>
          )}

          {calcError && <div className="text-red-500 bg-red-950/20 p-4 rounded mt-4">{calcError}</div>}
          <button onClick={calculate} className="btn btn-primary w-full mt-4">{t('toolUI.calculateArea')}</button>
          <details className="my-3">
            <summary>{t('toolUI.reportDetails')}</summary>
            <label>{t('toolUI.projectAndParcel')}<input className="input" value={job} onChange={e => setJob(e.target.value)} /></label>
            <label>{t('toolUI.coordinateRefOrGrid')}<input className="input" value={grid} onChange={e => setGrid(e.target.value)} /></label>
            <label>{t('toolUI.revision')}<input className="input" value={revision} onChange={e => setRevision(e.target.value)} /></label>
          </details>
          {steps && method === 'coordinate' && <ParcelPlanExport
            points={points.map(p=>({easting:Number(p.e),northing:Number(p.n)}))}
            job={job} grid={grid} revision={revision} />}
          {steps && (
            <div className="flex gap-2 mt-4">
              <button
                onClick={() => {
                  generatePDF(
                    { title: 'Area Computation Sheet', reference: 'Survey Regulations 1994 | Survey Act Cap 299 | RDM 1.1 (2025)' },
                    [
                      { title: 'Draft for review', rows: [
                        { label: 'Project / parcel', value: job.trim() || 'Unspecified' },
                        { label: 'Reference (declared)', value: grid.trim() || 'Unspecified' },
                        { label: 'Revision', value: revision.trim() || 'Unassigned' },
                      ] },
                      { title: 'Computation Steps', rows: steps.map((s: SolutionStep) => ({ label: s.label, value: printableStep(s) })) },
                    ],
                    method === 'coordinate' ? [
                      { title: 'Coordinate List', headers: ['Point', 'Northing (m)', 'Easting (m)'], rows: points.filter(p => p.n && p.e).map((p, i) => [String.fromCharCode(65 + i), p.n, p.e]) },
                    ] : [
                      { title: 'Offset Data', headers: ['Ordinate (m)', 'Interval (m)'], rows: offsets.split(',').map(s => s.trim()).filter(Boolean).map(o => [o, interval]) },
                    ],
                  )
                }}
                className="btn btn-secondary flex-1 inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" /> {t('toolUI.exportPdf')}
              </button>
              <button
                onClick={() => {
                  if (method === 'coordinate') {
                    const csv = toCSV(
                      ['Point', 'Northing (m)', 'Easting (m)'],
                      points.filter(p => p.n && p.e).map((p, i) => [String.fromCharCode(65 + i), p.n, p.e]),
                    )
                    downloadCSV(csv, 'area-coordinates')
                  } else {
                    const csv = toCSV(
                      ['Ordinate (m)', 'Interval (m)', 'Method'],
                      offsets.split(',').map(s => s.trim()).filter(Boolean).map(o => [o, interval, method]),
                    )
                    downloadCSV(csv, 'area-offsets')
                  }
                }}
                className="btn btn-secondary flex-1 inline-flex items-center justify-center gap-2"
              >
                <Download className="w-4 h-4" /> {t('toolUI.exportCsv')}
              </button>
            </div>
          )}
        </div>

        {steps ? <SolutionStepsRenderer title={solutionTitle} steps={steps} /> : null}
      </div>
    </div>
  );
}
