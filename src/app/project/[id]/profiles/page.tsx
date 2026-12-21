'use client';
import { loadingText } from '@/lib/i18n/loadingText'
import { useParams } from 'next/navigation'

import { useState, useEffect, useCallback } from 'react';
import { createClient } from '@/lib/api-client/client';
import Link from 'next/link';
import { computeChainageTable } from '@/lib/engine/chainage'
import { generateLongitudinalProfileSvg } from '@/lib/reports/profileSvg'
import { logger } from '@/lib/logger'
import type { SurveyPoint } from '@/types/surveyPoint'
import { useTr } from '@/lib/i18n/client'

interface Project {
  id: string;
  name: string;
  location: string | null;
  utm_zone: number;
  hemisphere: string;
}

interface Alignment {
  id: string;
  name: string;
  description: string | null;
}

interface ChainagePoint {
  id: string;
  point_name: string;
  chainage: number;
  easting: number;
  northing: number;
  elevation: number;
}

interface CrossSection {
  id: string;
  chainage: number;
  offset_distance: number;
  offset_direction: string;
  elevation: number;
}

export default function ProfilesPage() {
  const tr = useTr()
  const params = useParams<{ id: string }>()
  const dbClient = createClient();
  const [project, setProject] = useState<Project | null>(null);
  const [points, setPoints] = useState<SurveyPoint[]>([]);
  const [loading, setLoading] = useState(true);
  
  const [alignments, setAlignments] = useState<Alignment[]>([]);
  const [selectedAlignment, setSelectedAlignment] = useState<Alignment | null>(null);
  const [chainagePoints, setChainagePoints] = useState<ChainagePoint[]>([]);
  const [crossSections, setCrossSections] = useState<CrossSection[]>([]);
  
  const [newAlignmentName, setNewAlignmentName] = useState('');
  const [selectedPoints, setSelectedPoints] = useState<SurveyPoint[]>([]);
  const [activeTab, setActiveTab] = useState<'create' | 'profile' | 'cross-sections'>('create');

  const [svgModalOpen, setSvgModalOpen] = useState(false);
  const [svgPage, setSvgPage] = useState<'A3' | 'A4'>('A3');
  const [svgOrientation, setSvgOrientation] = useState<'landscape' | 'portrait'>('landscape');
  const [svgHScale, setSvgHScale] = useState<number>(1000);
  const [svgVScale, setSvgVScale] = useState<number>(100);

  // Close the SVG preview on Escape (document-level, works regardless of focus)
  useEffect(() => {
    if (!svgModalOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSvgModalOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [svgModalOpen])

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const projRes = await dbClient
        .from('projects')
        .select('*')
        .eq('id', params.id)
        .single();
      if (projRes.data) setProject((projRes.data as unknown) as Project);

      const ptsRes = await dbClient
        .from('survey_points')
        .select('*')
        .eq('project_id', params.id)
        .order('name');
      if (ptsRes.data) setPoints((ptsRes.data as unknown) as SurveyPoint[]);

      const alignRes = await dbClient
        .from('alignments')
        .select('*')
        .eq('project_id', params.id)
        .order('created_at', { ascending: false });
      if (alignRes.data) setAlignments((alignRes.data as unknown) as Alignment[]);
    } catch (err) {
      logger.error('Error loading data:', { error: err });
    } finally {
      setLoading(false);
    }
  }, [dbClient, params.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const loadAlignmentData = async (alignmentId: string) => {
    const cpRes = await dbClient
      .from('chainage_points')
      .select('*')
      .eq('alignment_id', alignmentId)
      .order('chainage');
    if (cpRes.data) setChainagePoints((cpRes.data as unknown) as ChainagePoint[]);

    const csRes = await dbClient
      .from('cross_sections')
      .select('*')
      .eq('alignment_id', alignmentId)
      .order('chainage');
    if (csRes.data) setCrossSections((csRes.data as unknown) as CrossSection[]);
  };

  const createAlignment = async () => {
    if (!newAlignmentName || selectedPoints.length < 2) return;

    try {
      const alignInsRes = await dbClient
        .from('alignments')
        .insert({
          project_id: params.id,
          name: newAlignmentName
        })
        .select()
        .single();

      const alignment = (alignInsRes.data as unknown) as Alignment;
      if (alignInsRes.error) throw alignInsRes.error;

      const first = selectedPoints[0]
      const table = computeChainageTable({
        start: { easting: first.easting, northing: first.northing },
        startName: first.name,
        startChainage: 0,
        alignment: selectedPoints.slice(1).map((p) => ({ name: p.name, easting: p.easting, northing: p.northing })),
      })

      const byName = new Map(selectedPoints.map((p) => [p.name, p]))
      const chainageData = table.map((row) => {
        const source = byName.get(row.pointName)
        return {
          alignment_id: (alignment as { id: string }).id,
          project_id: params.id,
          point_name: row.pointName,
          chainage: row.chainage,
          easting: row.easting,
          northing: row.northing,
          elevation: source?.elevation ?? 0,
        }
      })

      await dbClient.from('chainage_points').insert(chainageData)

      setNewAlignmentName('');
      setSelectedPoints([]);
      await loadData();
      const typedAlignment = (alignment as unknown) as Alignment;
      setSelectedAlignment(typedAlignment);
      await loadAlignmentData(typedAlignment.id);
      setActiveTab('profile');
    } catch (err) {
      logger.error('Error creating alignment:', { error: err });
    }
  };

  const togglePointSelection = (point: SurveyPoint) => {
    if (selectedPoints.find((p) => p.id === point.id)) {
      setSelectedPoints(selectedPoints.filter((p) => p.id !== point.id));
    } else {
      setSelectedPoints([...selectedPoints, point]);
    }
  };

  const handleAlignmentSelect = async (alignment: Alignment) => {
    setSelectedAlignment(alignment);
    await loadAlignmentData(alignment.id);
    setActiveTab('profile');
  };

  const addCrossSection = async (chainage: number) => {
    if (!selectedAlignment) return;

    const centerPoint = chainagePoints.find((cp) => Math.abs(cp.chainage - chainage) < 0.001);
    
    await dbClient.from('cross_sections').insert({
      alignment_id: selectedAlignment.id,
      chainage,
      offset_distance: 0,
      offset_direction: 'center',
      elevation: centerPoint?.elevation || 0
    });

    await loadAlignmentData(selectedAlignment.id);
  };

  const formatChainage = (value: number): string => {
    const km = Math.floor(value / 1000);
    const m = value % 1000;
    return `${km}+${m.toFixed(3).padStart(3, '0')}`;
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[var(--bg-primary)] flex items-center justify-center">
        <div className="text-[var(--accent)]">{loadingText()}</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-primary)] text-[var(--text-primary)]">
      <div className="border-b border-[var(--border-color)] bg-[var(--bg-card)]">
        <div className="max-w-7xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div>
              <Link href={`/project/${params.id}`} className="text-[var(--accent)] hover:underline text-sm">
                ← Back to Project
              </Link>
              <h1 className="text-2xl font-bold mt-1">Profile Generator</h1>
              <p className="text-[var(--text-muted)] text-sm">{project?.name}</p>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => setActiveTab('create')}
                className={`px-4 py-2 rounded text-sm font-medium ${
                  activeTab === 'create' ? 'bg-[var(--accent)] text-black' : 'bg-[var(--bg-tertiary)] text-[var(--text-primary)]'
                }`}
              >
                Create Alignment
              </button>
              <button
                onClick={() => setActiveTab('profile')}
                disabled={!selectedAlignment}
                className={`px-4 py-2 rounded text-sm font-medium ${
                  activeTab === 'profile' ? 'bg-[var(--accent)] text-black' : 'bg-[var(--bg-tertiary)] text-[var(--text-primary)]'
                } disabled:opacity-50`}
              >
                Longitudinal Profile
              </button>
              <button
                onClick={() => setActiveTab('cross-sections')}
                disabled={!selectedAlignment}
                className={`px-4 py-2 rounded text-sm font-medium ${
                  activeTab === 'cross-sections' ? 'bg-[var(--accent)] text-black' : 'bg-[var(--bg-tertiary)] text-[var(--text-primary)]'
                } disabled:opacity-50`}
              >
                Cross Sections
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 py-6">
        {activeTab === 'create' && (
          <div className="space-y-6">
            <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-xl p-6">
              <h2 className="text-lg font-semibold mb-4">Create New Alignment</h2>
              <div className="grid md:grid-cols-3 gap-4">
                <div>
                  <label className="label" htmlFor="alignment-name">Alignment Name</label>
                  <input id="alignment-name"
                    className="input"
                    value={newAlignmentName}
                    onChange={e => setNewAlignmentName(e.target.value)}
 placeholder="e.g., Main Road Centerline"
                  />
                </div>
                <div className="md:col-span-2 flex items-end">
                  <button
                    onClick={createAlignment}
                    disabled={!newAlignmentName || selectedPoints.length < 2}
                    className="px-6 py-2 bg-[var(--accent)] hover:bg-[var(--accent-dim)] text-black font-semibold rounded disabled:opacity-50"
                  >
                    Create Alignment
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-xl p-6">
              <h3 className="font-semibold mb-4">Select Points for Alignment (in order)</h3>
              <p className="text-sm text-[var(--text-muted)] mb-4">Click points in the order they appear along the centerline</p>
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2 max-h-64 overflow-y-auto">
                {points.map((point) => (
                  <button
                    key={point.id}
                    onClick={() => togglePointSelection(point)}
                    className={`p-3 rounded text-left transition-colors ${
                      selectedPoints.find((p) => p.id === point.id)
                        ? 'bg-[var(--accent)] text-black'
                        : 'bg-[var(--bg-tertiary)] hover:bg-[var(--border-hover)] text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="font-medium">{point.name}</div>
                    <div className="text-xs opacity-75">
                      E: {point.easting.toFixed(0)}
                    </div>
                    <div className="text-xs opacity-75">
                      N: {point.northing.toFixed(0)}
                    </div>
                    {point.elevation && (
                      <div className="text-xs opacity-75">
                        RL: {point.elevation.toFixed(2)}
                      </div>
                    )}
                  </button>
                ))}
              </div>
              {selectedPoints.length > 0 && (
                <div className="mt-4 p-3 bg-[color-mix(in_srgb,var(--bg-tertiary)_50%,transparent)] rounded">
                  <span className="text-sm text-[var(--text-secondary)]">Selected: </span>
                  <span className="text-[var(--accent)]">
                    {selectedPoints.map((p) => p.name).join(' → ')}
                  </span>
                </div>
              )}
            </div>

            {alignments.length > 0 && (
              <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-xl p-6">
                <h3 className="font-semibold mb-4">Existing Alignments</h3>
                <div className="space-y-2">
                  {alignments.map((alignment) => (
                    <button
                      key={alignment.id}
                      onClick={() => handleAlignmentSelect(alignment)}
                      className="w-full p-3 bg-[var(--bg-tertiary)] hover:bg-[var(--border-hover)] rounded text-left flex justify-between items-center"
                    >
                      <span className="font-medium">{alignment.name}</span>
                      <span className="text-[var(--accent)]">View →</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'profile' && selectedAlignment && (
          <div className="space-y-6">
            <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-xl p-6">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold">Longitudinal Profile - {selectedAlignment.name}</h2>
                <button
                  onClick={() => setSvgModalOpen(true)}
                  className="px-4 py-2 bg-[var(--bg-tertiary)] hover:bg-[var(--border-hover)] text-[var(--text-primary)] rounded text-sm"
                >
                  Export SVG
                </button>
              </div>

              {chainagePoints.length > 0 ? (
                <>
                  <ProfileChart points={chainagePoints} />

                  {svgModalOpen && (
                    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
                      <button type="button" aria-label="Close preview" tabIndex={-1} className="absolute inset-0 cursor-pointer border-0 p-0" onClick={() => setSvgModalOpen(false)} />
                      <div className="relative w-full max-w-2xl rounded-2xl border border-[var(--border-color)] bg-[var(--bg-secondary)] p-5 shadow-2xl" role="dialog" aria-modal="true" aria-label="Export profile SVG">
                        <div className="flex items-center justify-between mb-4">
                          <div className="text-lg font-semibold text-[var(--text-primary)]">Export profile SVG (to-scale)</div>
                          <button onClick={() => setSvgModalOpen(false)} className="px-3 py-1 rounded bg-[var(--bg-tertiary)] hover:bg-[var(--border-hover)] text-[var(--text-primary)]">
                            [x]
                          </button>
                        </div>

                        <div className="grid md:grid-cols-2 gap-4">
                          <div className="rounded-xl bg-[color-mix(in_srgb,var(--bg-primary)_40%,transparent)] border border-[var(--border-color)] p-4">
                            <div className="text-xs text-[var(--text-muted)] uppercase tracking-wider mb-2">Page</div>
                            <div className="flex gap-2">
                              <select value={svgPage} onChange={(e) => setSvgPage(e.target.value as 'A3' | 'A4')} className="flex-1 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded px-3 py-2 text-[var(--text-primary)]">
                                <option value="A3">A3</option>
                                <option value="A4">A4</option>
                              </select>
                              <select value={svgOrientation} onChange={(e) => setSvgOrientation(e.target.value as 'landscape' | 'portrait')} className="flex-1 bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded px-3 py-2 text-[var(--text-primary)]">
                                <option value="landscape">Landscape</option>
                                <option value="portrait">Portrait</option>
                              </select>
                            </div>
                            <p className="text-xs text-[var(--text-muted)] mt-2">Print at 100% for true scale.</p>
                          </div>

                          <div className="rounded-xl bg-[color-mix(in_srgb,var(--bg-primary)_40%,transparent)] border border-[var(--border-color)] p-4">
                            <div className="text-xs text-[var(--text-muted)] uppercase tracking-wider mb-2">Scales</div>
                            <div className="grid grid-cols-2 gap-2">
                              <label className="text-xs text-[var(--text-secondary)]">
                                Horizontal (1:)
                                <input aria-label="Horizontal scale" inputMode="numeric" value={svgHScale} onChange={(e) => setSvgHScale(parseInt(e.target.value || '1000', 10) || 1000)} className="mt-1 w-full bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded px-3 py-2 text-[var(--text-primary)] font-mono" />
                              </label>
                              <label className="text-xs text-[var(--text-secondary)]">
                                Vertical (1:)
                                <input aria-label="Vertical scale" inputMode="numeric" value={svgVScale} onChange={(e) => setSvgVScale(parseInt(e.target.value || '100', 10) || 100)} className="mt-1 w-full bg-[var(--bg-secondary)] border border-[var(--border-color)] rounded px-3 py-2 text-[var(--text-primary)] font-mono" />
                              </label>
                            </div>
                            <p className="text-xs text-[var(--text-muted)] mt-2">If a scale won’t fit, METARDU will auto-fit to the nearest standard scale.</p>
                          </div>
                        </div>

                        <div className="mt-5 flex items-center justify-end gap-2">
                          <button onClick={() => setSvgModalOpen(false)} className="px-4 py-2 rounded bg-[var(--bg-tertiary)] hover:bg-[var(--border-hover)] text-[var(--text-primary)]">
                            Cancel
                          </button>
                          <button
                            onClick={() => {
                              const svgText = generateLongitudinalProfileSvg(
                                chainagePoints.map((p) => ({ chainage: p.chainage, elevation: p.elevation, label: p.point_name })),
                                {
                                  page: svgPage,
                                  orientation: svgOrientation,
                                  horizontalScaleDenom: svgHScale,
                                  verticalScaleDenom: svgVScale,
                                  title: 'LONGITUDINAL PROFILE',
                                  subtitle: `${project?.name ?? ''} — ${selectedAlignment.name}`.trim(),
                                }
                              );
                              const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = `${selectedAlignment.name}_profile_${svgPage}_${svgOrientation}_H${svgHScale}_V${svgVScale}.svg`;
                              a.click();
                              URL.revokeObjectURL(url);
                              setSvgModalOpen(false);
                            }}
                            className="px-4 py-2 rounded bg-[var(--accent)] hover:bg-[var(--accent-dim)] text-black font-semibold"
                          >
                            Download SVG
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                  
                  <div className="mt-6 grid grid-cols-4 gap-4">
                    <div className="bg-[color-mix(in_srgb,var(--bg-tertiary)_50%,transparent)] p-3 rounded">
                      <div className="text-xs text-[var(--text-muted)]">Start Chainage</div>
                      <div className="text-[var(--accent)] font-mono">{formatChainage(chainagePoints[0]?.chainage || 0)}</div>
                    </div>
                    <div className="bg-[color-mix(in_srgb,var(--bg-tertiary)_50%,transparent)] p-3 rounded">
                      <div className="text-xs text-[var(--text-muted)]">End Chainage</div>
                      <div className="text-[var(--accent)] font-mono">{formatChainage(chainagePoints[chainagePoints.length - 1]?.chainage || 0)}</div>
                    </div>
                    <div className="bg-[color-mix(in_srgb,var(--bg-tertiary)_50%,transparent)] p-3 rounded">
                      <div className="text-xs text-[var(--text-muted)]">Lowest Point</div>
                      <div className="text-[var(--text-primary)] font-mono">
                        {Math.min(...chainagePoints.map((p) => p.elevation)).toFixed(3)} m
                      </div>
                    </div>
                    <div className="bg-[color-mix(in_srgb,var(--bg-tertiary)_50%,transparent)] p-3 rounded">
                      <div className="text-xs text-[var(--text-muted)]">Highest Point</div>
                      <div className="text-[var(--text-primary)] font-mono">
                        {Math.max(...chainagePoints.map((p) => p.elevation)).toFixed(3)} m
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-[var(--text-muted)]">No chainage points found</p>
              )}
            </div>

            <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-xl p-6">
              <h3 className="font-semibold mb-4">Chainage Points Table</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[var(--border-color)]">
                      <th className="text-left py-2 text-[var(--text-secondary)]">Point</th>
                      <th className="text-right py-2 text-[var(--text-secondary)]">Chainage</th>
                      <th className="text-right py-2 text-[var(--text-secondary)]">Easting</th>
                      <th className="text-right py-2 text-[var(--text-secondary)]">Northing</th>
                      <th className="text-right py-2 text-[var(--text-secondary)]">Elevation</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chainagePoints.map((cp) => (
                      <tr key={cp.id} className="border-b border-[var(--border-color)]">
                        <td className="py-2 text-[var(--text-primary)]">{cp.point_name}</td>
                        <td className="py-2 text-right font-mono text-[var(--accent)]">{formatChainage(cp.chainage)}</td>
                        <td className="py-2 text-right font-mono text-[var(--text-primary)]">{cp.easting.toFixed(3)}</td>
                        <td className="py-2 text-right font-mono text-[var(--text-primary)]">{cp.northing.toFixed(3)}</td>
                        <td className="py-2 text-right font-mono text-[var(--text-primary)]">{cp.elevation.toFixed(3)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'cross-sections' && selectedAlignment && (
          <div className="space-y-6">
            <div className="bg-[var(--bg-card)] border border-[var(--border-color)] rounded-xl p-6">
              <h2 className="text-lg font-semibold mb-4">Cross Sections - {selectedAlignment.name}</h2>
              <p className="text-sm text-[var(--text-muted)] mb-4">
                Select a chainage station to add cross section observations
              </p>

              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 mb-6">
                {chainagePoints.map((cp) => {
                  const hasCrossSection = crossSections.some((cs) => Math.abs(cs.chainage - cp.chainage) < 0.001);
                  return (
                    <button
                      key={cp.id}
                      onClick={() => addCrossSection(cp.chainage)}
                      className={`p-3 rounded text-center transition-colors ${
                        hasCrossSection
                          ? 'bg-green-900/30 border border-green-700 text-green-400'
                          : 'bg-[var(--bg-tertiary)] hover:bg-[var(--border-hover)] text-[var(--text-primary)]'
                      }`}
                    >
                      <div className="font-mono text-[var(--accent)]">{formatChainage(cp.chainage)}</div>
                      <div className="text-xs mt-1">
                        {hasCrossSection ? 'Has Data' : 'Add XS'}
                      </div>
                    </button>
                  );
                })}
              </div>

              <CrossSectionTable crossSections={crossSections} chainagePoints={chainagePoints} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ProfileChart({ points }: { points: ChainagePoint[] }) {
  const tr = useTr()
  const width = 800;
  const height = 300;
  const padding = 60;

  if (points.length === 0) return null;

  const elevations = points.map((p) => p.elevation);
  const minElev = Math.min(...elevations);
  const maxElev = Math.max(...elevations);
  const minCh = Math.min(...points.map((p) => p.chainage));
  const maxCh = Math.max(...points.map((p) => p.chainage));
  const chRange = maxCh - minCh || 1;
  const elevRange = maxElev - minElev || 1;

  function toX(ch: number) {
    return padding + ((ch - minCh) / chRange) * (width - padding * 2);
  }

  function toY(elev: number) {
    return height - padding - ((elev - minElev) / elevRange) * (height - padding * 2);
  }

  const pathData = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toX(p.chainage)} ${toY(p.elevation)}`)
    .join(' ');

  return (
    <svg
      id="profile-svg"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid meet"
      fontFamily="JetBrains Mono, monospace"
      className="bg-[var(--bg-secondary)] rounded border border-amber-500/30 w-full"
    >
      <defs>
        <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
          <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#ffffff" strokeOpacity="0.08" strokeWidth="0.6" />
        </pattern>
      </defs>
      <rect width={width} height={height} fill="#0b1020" />
      <rect width={width} height={height} fill="url(#grid)" />
      
      <path d={pathData} stroke="#D17B47" strokeWidth={2} fill="none"/>
      
      {points.map((p) => (
        <g key={p.id}>
          <circle cx={toX(p.chainage)} cy={toY(p.elevation)} r={4} fill="#D17B47"/>
          <text x={toX(p.chainage)} y={height - 10} fill="white" fontSize={9} textAnchor="middle">
            {Math.round(p.chainage)}
          </text>
          <text x={toX(p.chainage)} y={toY(p.elevation) - 8} fill="white" fontSize={7} textAnchor="middle">
            {p.elevation.toFixed(2)}
          </text>
        </g>
      ))}
      
      <line x1={padding} y1={padding} x2={padding} y2={height - padding} stroke="white" strokeWidth={1}/>
      <line x1={padding} y1={height - padding} x2={width - padding} y2={height - padding} stroke="white" strokeWidth={1}/>
      
      <text x={width / 2} y={height - 5} fill="gray" fontSize={10} textAnchor="middle">
        Chainage (m)
      </text>
      <text x={15} y={height / 2} fill="gray" fontSize={10} textAnchor="middle" transform={`rotate(-90, 15, ${height / 2})`}>
{tr('ui.elevationM')}
      </text>
      
      <text x={width - padding} y={padding} fill="#D17B47" fontSize={10} fontWeight="bold">
        PROFILE
      </text>
    </svg>
  );
}

function CrossSectionTable({ crossSections }: { crossSections: CrossSection[]; chainagePoints: ChainagePoint[] }) {
  const tr = useTr()
  const groupedSections: { [key: number]: CrossSection[] } = {};
  
  crossSections.forEach((cs) => {
    if (!groupedSections[cs.chainage]) {
      groupedSections[cs.chainage] = [];
    }
    groupedSections[cs.chainage].push(cs);
  });

  const formatChainage = (value: number): string => {
    const km = Math.floor(value / 1000);
    const m = value % 1000;
    return `${km}+${m.toFixed(3).padStart(3, '0')}`;
  };

  if (Object.keys(groupedSections).length === 0) {
    return (
      <div className="text-center py-8 text-[var(--text-muted)]">
        <p>No cross sections added yet.</p>
        <p className="text-sm">Click on a chainage station above to add cross section data.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {Object.entries(groupedSections).map(([ch, sections]) => {
        const center = sections.find((s) => s.offset_direction === 'center');
        const left = sections.find((s) => s.offset_direction === 'left');
        const right = sections.find((s) => s.offset_direction === 'right');
        
        return (
          <div key={ch} className="bg-[color-mix(in_srgb,var(--bg-tertiary)_50%,transparent)] rounded-lg p-4">
            <h4 className="text-[var(--accent)] font-mono mb-2">{formatChainage(parseFloat(ch))}</h4>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--border-color)]">
                  <th className="text-left py-1 text-[var(--text-secondary)]">Position</th>
                  <th className="text-right py-1 text-[var(--text-secondary)]">Offset (m)</th>
                  <th className="text-right py-1 text-[var(--text-secondary)]">{tr('ui.elevationM')}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-[var(--border-color)]">
                  <td className="py-1 text-[var(--text-primary)]">Left</td>
                  <td className="py-1 text-right font-mono text-[var(--text-primary)]">
                    {left ? left.offset_distance.toFixed(3) : '—'}
                  </td>
                  <td className="py-1 text-right font-mono text-[var(--text-primary)]">
                    {left ? left.elevation.toFixed(3) : '—'}
                  </td>
                </tr>
                <tr className="border-b border-[var(--border-color)] bg-[color-mix(in_srgb,var(--accent)_10%,transparent)]">
                  <td className="py-1 text-[var(--accent)] font-medium">Center</td>
                  <td className="py-1 text-right font-mono text-[var(--accent)]">0.000</td>
                  <td className="py-1 text-right font-mono text-[var(--accent)]">
                    {center ? center.elevation.toFixed(3) : '—'}
                  </td>
                </tr>
                <tr>
                  <td className="py-1 text-[var(--text-primary)]">Right</td>
                  <td className="py-1 text-right font-mono text-[var(--text-primary)]">
                    {right ? right.offset_distance.toFixed(3) : '—'}
                  </td>
                  <td className="py-1 text-right font-mono text-[var(--text-primary)]">
                    {right ? right.elevation.toFixed(3) : '—'}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}
