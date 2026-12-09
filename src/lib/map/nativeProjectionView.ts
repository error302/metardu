'use client';

// ---------------------------------------------------------------------------
// nativeProjectionView.ts — Native project-CRS view support for Metardu
// ---------------------------------------------------------------------------
// Creates OpenLayers views in the project's declared calculation/display frame
// so surveyors can work in Eastings/Northings instead of Web Mercator.
//
// The CRS authority in spatial/projectCrs.ts is the only source of projection
// metadata and proj4 definitions. There is no private country registry and no
// fallback centre: a view without an explicit centre is an input error.
//
// All OpenLayers imports use dynamic import() for SSR safety.
// No `import type` used (Jest 30 + Babel constraint).
// ---------------------------------------------------------------------------

import {
  registerProjectProjection,
  SRID_21037,
} from '@/lib/map/projection';
import {
  describeCrs,
  getRegisteredCrsDefinition,
} from '@/lib/spatial/projectCrs';

// ---- Interfaces -----------------------------------------------------------

/** Options for creating a native projection view. */
interface NativeViewOptions {
  /** Explicit target projection, e.g. the project's declared EPSG code. */
  projection: string;
  /** Required centre in the target projection [Easting, Northing]. */
  center: [number, number];
  /** Initial zoom level (default 14). */
  zoom?: number;
  /** Minimum allowed zoom level (default 4). */
  minZoom?: number;
  /** Maximum allowed zoom level (default 22). */
  maxZoom?: number;
  /** Optional caller-supplied extent [west, south, east, north]. */
  extent?: [number, number, number, number];
}

/** Metadata about a projection registered with the CRS authority. */
interface ProjectionConfig {
  /** Canonical EPSG code, e.g. 'EPSG:21037'. */
  code: string;
  /** Human-readable projection name. */
  name: string;
  /** Datum reported by the authority; never inferred locally. */
  datum: string;
  /** UTM zone number when the authority describes one. */
  zone?: number;
  /** Hemisphere when applicable. */
  hemisphere?: 'N' | 'S';
  /** Full proj4 definition string from the authority. */
  proj4def: string;
}

// ---- Internal registration state ------------------------------------------

/** Canonical codes already handed to OpenLayers in this session. */
const extendedRegistered = new Set<string>();

function unknownProjectionError(code: string): Error {
  return new Error(
    `Unknown or unregistered projection "${code}". Register the project CRS ` +
      'explicitly with the CRS authority before creating a map view.',
  );
}

// ---- Exported functions ----------------------------------------------------

/**
 * Register one explicitly declared projection with OpenLayers.
 *
 * Unlike the old country-specific registry, this does not enumerate Kenyan
 * zones or invent extents. The shared authority resolves the exact definition
 * and rejects display-only, geographic, or unknown frames. Safe to repeat.
 */
export async function registerExtendedProjections(
  projection: string,
): Promise<void> {
  const config = getProjectionConfig(projection);
  if (!config) throw unknownProjectionError(projection);
  if (extendedRegistered.has(config.code)) return;

  await registerProjectProjection(config.code);
  extendedRegistered.add(config.code);
}

/**
 * Creates an OpenLayers View in an explicitly declared projected CRS.
 *
 * `center` is required. METARDU must never move a project to a remembered
 * Nairobi (or any other) location merely because its centre was omitted.
 *
 * @example
 *   const view = await createNativeView({
 *     projection: projectCrs,
 *     center: projectCenter,
 *     zoom: 16,
 *   });
 */
export async function createNativeView(
  options: NativeViewOptions,
): Promise<import('ol/View').default> {
  const config = getProjectionConfig(options.projection);
  if (!config) throw unknownProjectionError(options.projection);

  const center = options.center;
  if (
    !Array.isArray(center) ||
    center.length !== 2 ||
    !center.every((ordinate) => Number.isFinite(ordinate))
  ) {
    throw new Error(
      'createNativeView: an explicit finite [Easting, Northing] centre is required',
    );
  }

  await registerExtendedProjections(config.code);
  const { default: View } = await import('ol/View');

  return new View({
    projection: config.code,
    center,
    zoom: options.zoom ?? 14,
    minZoom: options.minZoom ?? 4,
    maxZoom: options.maxZoom ?? 22,
    ...(options.extent ? { extent: options.extent } : {}),
  });
}

/**
 * Convenience function for an explicitly requested Arc 1960 / UTM zone 37S
 * view. The centre remains mandatory; this helper supplies no location default.
 */
export async function createArc1960View(
  center: [number, number],
  zoom?: number,
): Promise<import('ol/View').default> {
  return createNativeView({
    projection: SRID_21037,
    center,
    zoom: zoom ?? 14,
  });
}

/**
 * Return metadata from the shared CRS authority, or undefined when the code is
 * not registered. WGS84 UTM zones are materialised by that authority on demand.
 */
export function getProjectionConfig(code: string): ProjectionConfig | undefined {
  const info = describeCrs(code);
  if (!info) return undefined;

  try {
    const { def } = getRegisteredCrsDefinition(code);
    return {
      code: info.code,
      name: info.name,
      datum: info.datum,
      zone: info.zone,
      hemisphere: info.hemisphere,
      proj4def: def,
    };
  } catch {
    return undefined;
  }
}

/**
 * Switch an existing map to a different registered projection.
 *
 * The current centre is transformed from the actual source CRS to the explicit
 * target CRS. Zoom and caller-owned view limits are preserved. If the source
 * view has no centre, switching fails rather than inventing a project location.
 */
export async function switchMapView(
  map: { getView: () => import('ol/View').default | null; setView: (view: import('ol/View').default) => void },
  targetProjection: string,
): Promise<import('ol/View').default> {
  const targetConfig = getProjectionConfig(targetProjection);
  if (!targetConfig) throw unknownProjectionError(targetProjection);
  await registerExtendedProjections(targetConfig.code);

  const { transform } = await import('ol/proj');

  const currentView = map.getView();
  if (!currentView) {
    throw new Error('switchMapView: map has no current view');
  }

  const sourceProjection = currentView.getProjection();
  if (!sourceProjection) {
    throw new Error('switchMapView: current view has no projection');
  }

  const sourceCenter = currentView.getCenter();
  if (!sourceCenter) {
    throw new Error(
      'switchMapView: current view has no centre; set an explicit project centre before switching CRS',
    );
  }

  const targetCenter = transform(
    sourceCenter,
    sourceProjection,
    targetConfig.code,
  ) as [number, number];

  const newView = await createNativeView({
    projection: targetConfig.code,
    center: targetCenter,
    zoom: currentView.getZoom() ?? 14,
    minZoom: currentView.getMinZoom() ?? 4,
    maxZoom: currentView.getMaxZoom() ?? 22,
  });

  map.setView(newView);
  return newView;
}
