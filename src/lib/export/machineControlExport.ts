/**
 * Machine Control Data Export
 *
 * Generates data files for construction equipment guidance systems including
 * Trimble, Leica, Topcon, and generic formats.
 *
 * Reference:
 * - Trimble Business Center Data Formats
 * - Leica GSI Format Specification (GSI-8 / GSI-16)
 * - Topcon Magnet File Formats
 *
 * All coordinates in metres. No external dependencies.
 */

import { neutralizeCsvFormula } from './csvSafety'

// ─── Types ──────────────────────────────────────────────────────────────────

export interface MachineControlPoint {
  name: string;
  easting: number;
  northing: number;
  elevation: number;
  code: string;
  description?: string;
}

export interface MachineControlOptions {
  format:
    | 'trimble_csv'
    | 'leica_gsi'
    | 'topcon_csv'
    | 'generic_csv'
    | 'alignment_xml';
  coordinateSystem?: string;
  zone?: number;
  datum?: string;
}

export type MachineControlFormat = MachineControlOptions['format'];

export interface FormatDescriptor {
  id: MachineControlFormat;
  label: string;
  software: string;
  extension: string;
  description: string;
}

// ─── Format Registry ────────────────────────────────────────────────────────

export const MACHINE_FORMATS: FormatDescriptor[] = [
  {
    id: 'trimble_csv',
    label: 'Trimble Compatible CSV',
    software: 'Trimble Business Center',
    extension: '.csv',
    description:
      'CSV format compatible with Trimble Business Center point import (Name,E,N,Z,Code,Description).',
  },
  {
    id: 'leica_gsi',
    label: 'Leica GSI-16',
    software: 'Leica Geo Office',
    extension: '.gsi',
    description:
      'Leica GSI-16 fixed-width data record format for total station and GNSS instruments.',
  },
  {
    id: 'topcon_csv',
    label: 'Topcon CSV',
    software: 'Topcon Magnet',
    extension: '.csv',
    description:
      'Topcon Magnet-compatible CSV (Point ID,E,N,EL,Code) for machine control.',
  },
  {
    id: 'generic_csv',
    label: 'Generic CSV',
    software: 'Universal',
    extension: '.csv',
    description:
      'Universal comma-separated format (Name,Easting,Northing,Elevation,Code,Description).',
  },
  {
    id: 'alignment_xml',
    label: 'Alignment XML',
    software: 'Universal',
    extension: '.xml',
    description:
      'XML format for alignment and design data exchange between CAD and machine control.',
  },
];

// ─── Trimble CSV ────────────────────────────────────────────────────────────

/**
 * Export points in Trimble-compatible CSV format.
 *
 * Format: Name,E,N,Z,Code,Description
 * Header line identifies the source and format.
 *
 * @param points Machine control points to export
 * @returns Trimble-compatible CSV string
 */
export function exportTrimbleCSV(points: MachineControlPoint[]): string {
  const lines: string[] = [
    '# Metardu Machine Control Export — Trimble Compatible CSV',
    '# Format: Name,Easting,Northing,Elevation,Code,Description',
    '# Units: metres',
    `# Points: ${points.length}`,
    `# Date: ${new Date().toISOString()}`,
    '',
    'Name,Easting,Northing,Elevation,Code,Description',
  ];

  for (const p of points) {
    const name = escapeCsvField(p.name);
    const e = p.easting.toFixed(4);
    const n = p.northing.toFixed(4);
    const z = p.elevation.toFixed(4);
    const code = escapeCsvField(p.code);
    const desc = escapeCsvField(p.description || '');
    lines.push(`${name},${e},${n},${z},${code},${desc}`);
  }

  lines.push('');
  lines.push('# End');
  return lines.join('\n');
}

// ─── Leica GSI-16 ───────────────────────────────────────────────────────────

/**
 * Encode a GSI-16 word (23 characters, without the leading '*').
 *
 *   WW   = word index (2 digits)
 *   IIII = information field (4 chars, e.g. '..00' for metric coordinates)
 *   +/-  = sign
 *   DDDD…= 16-digit data field
 *
 * Numeric values are written in millimetres with unit flag 0 (metres × 1000),
 * which is what the METARDU GSI importers divide by 1000.  The 16-digit data
 * field holds full UTM coordinates without truncation.
 *
 * String values (point ID, code) are left-padded with zeros so that the
 * importers' leading-zero stripping returns the original text unchanged.
 */
function gsi16Word(
  wordIndex: number,
  info: string,
  value: string | number
): string {
  const wi = String(wordIndex).padStart(2, '0');
  const infoField = info.padEnd(4, '0').slice(0, 4);

  if (typeof value === 'string') {
    // Whitespace would split the word block for every GSI importer; encode it
    // as an underscore so the rest of the record stays readable.
    const text = value.replace(/\s+/g, '_');
    const data = text.slice(0, 16).padStart(16, '0');
    return `${wi}${infoField}+${data}`;
  }

  const sign = value < 0 ? '-' : '+';
  const millimetres = Math.round(Math.abs(value) * 1000);
  const data = String(millimetres);

  if (data.length > 16) {
    throw new Error(
      `GSI-16 cannot represent ${value} in millimetres (16-digit field); ` +
      'coordinate magnitude is out of range.'
    );
  }

  return `${wi}${infoField}${millimetres === 0 ? '+' : sign}${data.padStart(16, '0')}`;
}

/**
 * Export points in Leica GSI-16 format.
 *
 * Each line is one point block, matching what Leica instruments emit and what
 * the METARDU GSI importers read:
 *   11 = Point ID
 *   81 = Easting  (E)
 *   82 = Northing (N)
 *   83 = Elevation / reduced level
 *   71 = Feature code
 *
 * Only the first word of a line carries the '*' line marker; the remaining
 * words are space-separated (the importers strip a single leading '*').
 *
 * @param points Machine control points to export
 * @returns Leica GSI-16 formatted string
 */
export function exportLeicaGSI(points: MachineControlPoint[]): string {
  const lines: string[] = [];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const idx = i + 1;
    const idInfo = String(idx).padStart(4, '0');

    const words = [
      gsi16Word(11, idInfo, String(idx)), // Point ID
      gsi16Word(81, '..00', p.easting), // Easting
      gsi16Word(82, '..00', p.northing), // Northing
      gsi16Word(83, '..00', p.elevation), // Elevation
      gsi16Word(71, '..00', p.code), // Feature code
    ];

    lines.push(`*${words[0]} ${words.slice(1).join(' ')}`);
  }

  return lines.join('\n');
}

// ─── Topcon CSV ─────────────────────────────────────────────────────────────

/**
 * Export points in Topcon Magnet-compatible CSV format.
 *
 * Format: Point ID,E,N,EL,Code
 *
 * @param points Machine control points to export
 * @returns Topcon-compatible CSV string
 */
export function exportTopconCSV(points: MachineControlPoint[]): string {
  const lines: string[] = [
    '# Metardu Machine Control Export — Topcon Magnet CSV',
    '# Format: Point ID,Easting,Northing,Elevation,Code',
    '# Units: metres',
    `# Points: ${points.length}`,
    `# Date: ${new Date().toISOString()}`,
    '',
    'Point ID,E,N,EL,Code',
  ];

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const id = escapeCsvField(p.name || String(i + 1));
    const e = p.easting.toFixed(4);
    const n = p.northing.toFixed(4);
    const el = p.elevation.toFixed(4);
    const code = escapeCsvField(p.code);
    lines.push(`${id},${e},${n},${el},${code}`);
  }

  lines.push('');
  lines.push('# End');
  return lines.join('\n');
}

// ─── Generic CSV ────────────────────────────────────────────────────────────

/**
 * Export points in a universal CSV format.
 *
 * Format: Name,Easting,Northing,Elevation,Code,Description
 *
 * @param points Machine control points to export
 * @returns Generic CSV string
 */
export function exportGenericCSV(points: MachineControlPoint[]): string {
  const lines: string[] = [
    '# Metardu Machine Control Export — Generic CSV',
    '# Format: Name,Easting,Northing,Elevation,Code,Description',
    '# Units: metres',
    `# Points: ${points.length}`,
    `# Date: ${new Date().toISOString()}`,
    '',
    'Name,Easting,Northing,Elevation,Code,Description',
  ];

  for (const p of points) {
    const name = escapeCsvField(p.name);
    const e = p.easting.toFixed(4);
    const n = p.northing.toFixed(4);
    const z = p.elevation.toFixed(4);
    const code = escapeCsvField(p.code);
    const desc = escapeCsvField(p.description || '');
    lines.push(`${name},${e},${n},${z},${code},${desc}`);
  }

  lines.push('');
  lines.push('# End');
  return lines.join('\n');
}

// ─── Alignment XML ──────────────────────────────────────────────────────────

/**
 * Export points in a structured XML format for alignment and
 * design data exchange.
 *
 * The XML schema includes a header with project metadata and
 * a points collection with coordinate data.
 *
 * @param points Machine control points to export
 * @param name Project or alignment name
 * @param coordinateSystem Coordinate reference system identifier
 * @returns XML-formatted string
 */
export function exportAlignmentXML(
  points: MachineControlPoint[],
  name: string,
  coordinateSystem: string
): string {
  const date = new Date().toISOString().split('T')[0];
  const time = new Date().toISOString().split('T')[1].split('.')[0];

  const pointElements = points
    .map(
      (p) => `      <Point name="${escapeXmlAttr(p.name)}" code="${escapeXmlAttr(p.code)}">
        <Easting>${p.easting.toFixed(4)}</Easting>
        <Northing>${p.northing.toFixed(4)}</Northing>
        <Elevation>${p.elevation.toFixed(4)}</Elevation>${
          p.description
            ? `\n        <Description>${escapeXmlText(p.description)}</Description>`
            : ''
        }
      </Point>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<MachineControlData>
  <Header>
    <ProjectName>${escapeXmlText(name)}</ProjectName>
    <CoordinateSystem>${escapeXmlText(coordinateSystem)}</CoordinateSystem>
    <PointCount>${points.length}</PointCount>
    <GeneratedBy>Metardu</GeneratedBy>
    <Date>${date}</Date>
    <Time>${time}</Time>
  </Header>
  <Points>
${pointElements}
  </Points>
</MachineControlData>`;
}

// ─── Unified Export Dispatcher ──────────────────────────────────────────────

/**
 * Export machine control points in the specified format.
 *
 * Returns an object with the file content, suggested filename (without
 * project prefix), and file extension.
 *
 * @param points   Machine control points to export
 * @param options  Export format and metadata options
 * @returns Object with content, filename, and extension
 *
 * @example
 * ```ts
 * const result = exportMachineControl(points, {
 *   format: 'trimble_csv',
 *   coordinateSystem: 'UTM Zone 37S',
 * });
 * // result.content → CSV string
 * // result.ext → '.csv'
 * ```
 */
export function exportMachineControl(
  points: MachineControlPoint[],
  options: MachineControlOptions
): { content: string; filename: string; ext: string } {
  const { format, coordinateSystem = 'Local Grid', zone, datum } = options;
  const fmt = MACHINE_FORMATS.find((f) => f.id === format);
  const ext = fmt ? fmt.extension : '.csv';
  const filename = `machine_control${ext}`;

  let content: string;

  switch (format) {
    case 'trimble_csv':
      content = exportTrimbleCSV(points);
      break;

    case 'leica_gsi':
      content = exportLeicaGSI(points);
      break;

    case 'topcon_csv':
      content = exportTopconCSV(points);
      break;

    case 'generic_csv':
      content = exportGenericCSV(points);
      break;

    case 'alignment_xml':
      content = exportAlignmentXML(points, 'Machine Control Export', coordinateSystem);
      break;

    default:
      content = exportGenericCSV(points);
  }

  // Inject coordinate system info into header if provided.
  // GSI has no comment syntax: any '#' line would corrupt the fixed-width
  // records, so the coordinate system is not injected into it.
  if (coordinateSystem && format !== 'alignment_xml' && format !== 'leica_gsi') {
    const csLine = `# Coordinate System: ${coordinateSystem}`;
    if (zone) {
      const zoneLine = `# UTM Zone: ${zone}`;
      content = content.replace(
        '# Date:',
        `${csLine}\n${zoneLine}\n# Datum: ${datum || 'UNDECLARED (set project datum before exporting machine control)'}\n# Date:`
      );
    } else {
      content = content.replace('# Date:', `${csLine}\n# Date:`);
    }
  }

  return { content, filename, ext };
}

// ─── Utilities ──────────────────────────────────────────────────────────────

/**
 * Escape a CSV field: wrap in double quotes if it contains a comma,
 * newline, or double quote. Double any internal double quotes.
 */
function escapeCsvField(value: string): string {
  const safe = neutralizeCsvFormula(value);
  if (!safe) return '';
  if (safe.includes(',') || safe.includes('\n') || safe.includes('"')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Escape text for XML element content.
 */
function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Escape text for XML attribute values.
 */
function escapeXmlAttr(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
