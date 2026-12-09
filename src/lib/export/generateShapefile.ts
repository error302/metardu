import { generatePRJ } from './shapefile'
import { transformPoint, WGS84_CRS } from '@/lib/spatial/projectCrs'
import { horizontalCrsFor } from '@/lib/spatial/projectReferenceSystem'

/**
 * RFC 7946 GeoJSON coordinates are WGS84 longitude/latitude (SW-007).
 * The declared project grid (datum + UTM zone + hemisphere) is transformed
 * through the CRS authority; projected easting/northing values remain
 * available in feature properties. An undeclared or unregistered grid
 * throws instead of mislabelling projected metres as degrees.
 */
function toLonLat(easting: number, northing: number, sourceCrs: string): [number, number] {
  const [lon, lat] = transformPoint(easting, northing, sourceCrs, WGS84_CRS)
  return [lon, lat]
}

export interface BeaconData {
  id: string
  name: string
  type: string
  easting: number
  northing: number
  height?: number
  description?: string
}

export interface BoundaryLine {
  id: string
  from: string
  to: string
  fromEasting: number
  fromNorthing: number
  toEasting: number
  toNorthing: number
  bearing: number
  distance: number
}

export interface ParcelData {
  id: string
  lrNumber?: string
  boundaryPoints: Array<{ easting: number; northing: number }>
  area_sqm: number
  area_ha?: number
}

export async function generateShapefileZip(
  beacons: BeaconData[],
  boundaries: BoundaryLine[],
  parcels: ParcelData[],
  submissionNumber: string,
  utmZone: number,
  hemisphere: 'N' | 'S',
  datum: string
): Promise<Blob> {
  // projection.prj is the CRS declaration for the whole package; generatePRJ
  // throws when the datum is undeclared instead of mislabelling it WGS 84.
  const prjContent = generatePRJ({ zone: utmZone, hemisphere, datum, ellipsoid: '' })
  const sourceCrs = horizontalCrsFor(datum, utmZone, hemisphere)

  const parts: Array<{ name: string; blob: Blob }> = []

  if (beacons.length > 0) {
    const pointsGeoJSON = {
      type: 'FeatureCollection' as const,
      features: beacons.map((b: BeaconData) => ({
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: toLonLat(b.easting, b.northing, sourceCrs) },
        properties: {
          STATION: b.name,
          CLASS: b.type,
          NORTHING: b.northing.toFixed(3),
          EASTING: b.easting.toFixed(3),
          HEIGHT: b.height?.toFixed(3) ?? '',
        }
      }))
    }

    const pointsStr = JSON.stringify(pointsGeoJSON)
    parts.push({ name: `${submissionNumber}_Beacons.geojson`, blob: new Blob([pointsStr], { type: 'application/json' }) })
  }

  if (boundaries.length > 0) {
    const linesGeoJSON = {
      type: 'FeatureCollection' as const,
      features: boundaries.map((b: BoundaryLine) => ({
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: [
            toLonLat(b.fromEasting, b.fromNorthing, sourceCrs),
            toLonLat(b.toEasting, b.toNorthing, sourceCrs),
          ]
        },
        properties: {
          FROM: b.from,
          TO: b.to,
          BEARING: b.bearing.toFixed(4),
          DISTANCE: b.distance.toFixed(3),
        }
      }))
    }

    const linesStr = JSON.stringify(linesGeoJSON)
    parts.push({ name: `${submissionNumber}_BoundaryLines.geojson`, blob: new Blob([linesStr], { type: 'application/json' }) })
  }

  if (parcels.length > 0) {
    const polygonsGeoJSON = {
      type: 'FeatureCollection' as const,
      features: parcels.map((p: ParcelData) => ({
        type: 'Feature' as const,
        geometry: {
          type: 'Polygon' as const,
          coordinates: [p.boundaryPoints.map((pt: { easting: number; northing: number }) => toLonLat(pt.easting, pt.northing, sourceCrs))]
        },
        properties: {
          PARCEL_ID: p.id,
          LR_NUMBER: p.lrNumber ?? '',
          AREA_SQM: p.area_sqm.toFixed(3),
          AREA_HA: (p.area_ha ?? p.area_sqm / 10000).toFixed(4),
        }
      }))
    }

    const polygonsStr = JSON.stringify(polygonsGeoJSON)
    parts.push({ name: `${submissionNumber}_Parcels.geojson`, blob: new Blob([polygonsStr], { type: 'application/json' }) })
  }

  parts.push({ name: 'projection.prj', blob: new Blob([prjContent], { type: 'text/plain' }) })

  const combined = new Blob(parts.map((p) => p.blob), { type: 'application/zip' })
  return combined
}