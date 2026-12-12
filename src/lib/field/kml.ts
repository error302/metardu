import * as toGeoJSON from '@tmcw/togeojson';
import JSZip from 'jszip';

export async function parseKML(text: string): Promise<GeoJSON.FeatureCollection> {
  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'text/xml');
  return toGeoJSON.kml(doc) as GeoJSON.FeatureCollection;
}

/**
 * Defensive limits for untrusted KMZ archives.
 *
 * A KMZ is a ZIP: a few kilobytes of compressed input can expand to gigabytes.
 * 50 MB of uncompressed content across 200 entries comfortably covers real
 * exports (one KML plus a handful of icons or images) while bounding
 * worst-case browser memory.
 */
export const KMZ_DEFAULT_LIMITS = {
  maxEntries: 200,
  maxUncompressedBytes: 50 * 1024 * 1024,
} as const;

export interface KmzLimits {
  /** Maximum number of file entries. May only tighten the default. */
  maxEntries?: number;
  /** Maximum total uncompressed size. May only tighten the default. */
  maxUncompressedBytes?: number;
}

/** Minimal view of JSZip's internal text stream (see JSZipObject#internalStream). */
interface JSZipTextStream {
  on(event: 'data', handler: (chunk: string) => void): JSZipTextStream;
  on(event: 'end', handler: () => void): JSZipTextStream;
  on(event: 'error', handler: (error: Error) => void): JSZipTextStream;
  resume(): JSZipTextStream;
  pause(): JSZipTextStream;
}

function tightenLimit(value: number | undefined, maximum: number): number {
  if (value === undefined) return maximum;
  return Math.max(1, Math.min(value, maximum));
}

function megabytes(bytes: number): string {
  return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
}

/**
 * Uncompressed size recorded in the ZIP central directory. JSZip exposes it
 * only on its internal data object; it is read before any entry is inflated.
 * A missing or unknown size is treated as 0 and the streaming cap below still
 * applies.
 */
function declaredUncompressedSize(entry: JSZip.JSZipObject): number {
  const data = (entry as unknown as { _data?: { uncompressedSize?: number } })._data;
  const size = data?.uncompressedSize;
  return typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : 0;
}

/**
 * Inflate one entry as text while enforcing a hard character budget, so a
 * forged ZIP header cannot bypass the central-directory size check.
 */
async function readEntryTextCapped(entry: JSZip.JSZipObject, maxLength: number): Promise<string> {
  const stream = (entry as unknown as {
    internalStream(type: 'string'): JSZipTextStream;
  }).internalStream('string');

  return new Promise<string>((resolve, reject) => {
    const chunks: string[] = [];
    let total = 0;
    let settled = false;

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      stream.pause();
      reject(error);
    };

    stream.on('data', chunk => {
      if (settled) return;
      total += chunk.length;
      if (total > maxLength) {
        fail(new Error(`KMZ KML entry expands beyond the maximum uncompressed size of ${megabytes(maxLength)}`));
        return;
      }
      chunks.push(chunk);
    });
    stream.on('error', error => fail(error));
    stream.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(chunks.join(''));
    });
    stream.resume();
  });
}

export async function parseKMZ(buffer: ArrayBuffer, limits: KmzLimits = {}): Promise<GeoJSON.FeatureCollection> {
  const maxEntries = tightenLimit(limits.maxEntries, KMZ_DEFAULT_LIMITS.maxEntries);
  const maxUncompressedBytes = tightenLimit(limits.maxUncompressedBytes, KMZ_DEFAULT_LIMITS.maxUncompressedBytes);

  const zip = await JSZip.loadAsync(buffer);

  const fileEntries = Object.values(zip.files).filter(entry => !entry.dir);
  if (fileEntries.length > maxEntries) {
    throw new Error(`KMZ archive contains too many entries (${fileEntries.length} > ${maxEntries})`);
  }

  let declaredBytes = 0;
  for (const entry of fileEntries) {
    declaredBytes += declaredUncompressedSize(entry);
    if (declaredBytes > maxUncompressedBytes) {
      throw new Error(`KMZ archive expands beyond the maximum uncompressed size of ${megabytes(maxUncompressedBytes)}`);
    }
  }

  const kmlFile = fileEntries.find(entry => entry.name.endsWith('.kml'));
  if (!kmlFile) throw new Error('No KML file found inside KMZ archive');

  const kmlText = await readEntryTextCapped(kmlFile, maxUncompressedBytes);
  return parseKML(kmlText);
}
