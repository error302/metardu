/**
 * Phase 0 source-contract tests (plan F3/F4).
 *
 * Static regression guards: silent CRS defaults and hard-coded zone helpers
 * must not creep back. These read the sources directly so refactors cannot
 * quietly re-introduce the defects the plan closes.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const repoRoot = join(__dirname, '..', '..', '..', '..');
const read = (relPath: string): string => readFileSync(join(repoRoot, relPath), 'utf8');

describe('no silent CRS defaults (plan F3/F4)', () => {
  test('projection.ts: no defaulted fromSrid, no hard-coded to21037/to21036', () => {
    const src = read('src/lib/map/projection.ts');
    expect(src).not.toMatch(/fromSrid:\s*string\s*=/);
    expect(src).not.toMatch(/export async function to21037/);
    expect(src).not.toMatch(/export async function to21036/);
    expect(src).toMatch(/export async function toProjectCrs/);
  });

  test('WorkspaceMap.tsx: epsg has no default', () => {
    const src = read('src/components/workspace/WorkspaceMap.tsx');
    expect(src).not.toMatch(/epsg\s*=\s*'EPSG/);
  });

  test('SurveyMap.tsx: epsg has no default', () => {
    const src = read('src/components/map/SurveyMap.tsx');
    expect(src).not.toMatch(/epsg\s*=\s*'EPSG/);
  });

  test('qaOverlays.ts (moved gridOverlay): updateGridOverlay epsg has no default', () => {
    const src = read('src/lib/surveyMapEngine/ol/qaOverlays.ts');
    expect(src).toMatch(/epsg:\s*string/);
    expect(src).not.toMatch(/epsg:\s*string\s*=/);
  });

  test('SheetLayout.tsx: epsg prop has no default', () => {
    const src = read('src/components/map/SheetLayout.tsx');
    expect(src).not.toMatch(/epsg\s*=\s*'EPSG/);
    expect(src).toMatch(/epsg:\s*string/);
  });

  test('useVertexEditing.ts: epsg option has no default', () => {
    const src = read('src/hooks/useVertexEditing.ts');
    expect(src).not.toMatch(/epsg\s*=\s*'EPSG/);
    expect(src).toMatch(/epsg:\s*string/);
  });
});

describe('measurement uses the authority path (plan F1)', () => {
  test('useMeasurement.ts: authority math only, no CRS-less calculate*', () => {
    const src = read('src/hooks/useMeasurement.ts');
    expect(src).not.toMatch(/calculate(Distance|Area|Bearing)\b/);
    expect(src).toMatch(/surveyDistance/);
    expect(src).toMatch(/surveyArea/);
    expect(src).toMatch(/surveyBearing/);
    expect(src).toMatch(/fromDisplay/);
    expect(src).toMatch(/toDisplay/);
  });

  test('MeasurementTool.tsx: passes an explicit crs into useMeasurement', () => {
    const src = read('src/components/map/MeasurementTool.tsx');
    expect(src).not.toMatch(/useMeasurement\(map\)/);
    expect(src).toMatch(/useMeasurement\(map,\s*crs\)/);
    expect(src).toMatch(/crs:\s*string\s*\|\s*null/);
  });
});

describe('MAP-01: the declared project CRS reaches every operation', () => {
  test('traverseLayer.ts: no remembered SRID_21037; epsg is a required option', () => {
    const src = read('src/lib/map/traverseLayer.ts');
    expect(src).not.toMatch(/SRID_21037/);
    expect(src).toMatch(/epsg:\s*string;/);
    expect(src).not.toMatch(/epsg\s*=\s*'EPSG/);
    expect(src).not.toMatch(/options\?:/);
    expect(src).toMatch(/to3857\([^)]*,\s*epsg\)/);
  });

  test('subdivisionLayer.ts: no remembered SRID_21037; factories take a required epsg', () => {
    const src = read('src/lib/map/subdivisionLayer.ts');
    expect(src).not.toMatch(/SRID_21037/);
    expect(src).toMatch(/createSubdivisionLayer\(\s*\n?\s*result: SubdivisionResult,\s*\n?\s*epsg: string/);
    expect(src).toMatch(/createSplitLineLayer\(\s*\n?\s*splitLine: SplitLine \| null,\s*\n?\s*epsg: string/);
    expect(src).toMatch(/createRoadReservePreviewLayer\(\s*\n?\s*roadReserve: RoadReserveInfo,\s*\n?\s*epsg: string/);
    expect(src).not.toMatch(/epsg\s*=\s*'EPSG/);
  });

  test('useSubdivision.ts: epsg is required and threaded to transforms and layers', () => {
    const src = read('src/hooks/useSubdivision.ts');
    expect(src).not.toMatch(/SRID_21037/);
    expect(src).toMatch(/epsg:\s*string/);
    expect(src).not.toMatch(/epsg\s*=\s*'EPSG/);
    expect(src).toMatch(/toProjectCrs\(x,\s*y,\s*epsg\)/);
    expect(src).toMatch(/createSubdivisionLayer\(subResult,\s*epsg\)/);
    expect(src).toMatch(/createSplitLineLayer\(sLine,\s*epsg\)/);
    expect(src).toMatch(/createRoadReservePreviewLayer\(rrInfo,\s*epsg\)/);
  });

  test('SubdivisionPanel.tsx: epsg prop is required, has no default, and reaches the hook', () => {
    const src = read('src/components/subdivision/SubdivisionPanel.tsx');
    expect(src).toMatch(/epsg:\s*string/);
    expect(src).not.toMatch(/epsg\s*=\s*'EPSG/);
    expect(src).not.toMatch(/epsg\s*=\s*SRID/);
    expect(src).toMatch(/useSubdivision\(\{\s*\n?\s*epsg,/);
  });

  test('nativeProjectionView.ts: authority-backed, no private Kenya registry, no fallback centre', () => {
    const src = read('src/lib/map/nativeProjectionView.ts');
    expect(src).not.toMatch(/ALL_DEFS/);
    expect(src).not.toMatch(/KENYA_EXTENT/);
    expect(src).not.toMatch(/\[500_?000,\s*9_?840_?000\]/);
    expect(src).not.toMatch(/9840000/);
    expect(src).toMatch(/describeCrs/);
    expect(src).toMatch(/getRegisteredCrsDefinition/);
    expect(src).toMatch(/center:\s*\[number,\s*number\];/);
  });

  test('PushToTraverse.tsx: no fixed zone in component state; detection is the explicit empty choice', () => {
    const src = read('src/components/field/PushToTraverse.tsx');
    expect(src).not.toMatch(/useState<[^>]*>\(SRID_21037\)/);
    expect(src).toMatch(/Auto-detect zone from each beacon/);
  });

  test('surveyData.ts + apiSchemas.ts: no literal-SRID default, no Kenya bbox validation', () => {
    const survey = read('src/lib/validation/surveyData.ts');
    const api = read('src/lib/validation/apiSchemas.ts');
    const shared = read('src/lib/validation/projectedCoordinate.ts');
    for (const src of [survey, api]) {
      expect(src).not.toMatch(/z\.literal\(21037\)/);
      expect(src).not.toMatch(/prefault\(21037\)/);
      expect(src).not.toMatch(/KENYA_EASTING|KENYA_NORTHING/);
    }
    expect(shared).toMatch(/assertProjectedCrs/);
    expect(shared).toMatch(/validateCoordinateRange/);
    expect(shared).not.toMatch(/prefault/);
  });
});
