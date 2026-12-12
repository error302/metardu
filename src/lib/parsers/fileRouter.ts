import {
  ParsedInput,
  ParsedInputType,
  ExtractedBuildingData,
  MAX_FILE_SIZE,
  SUPPORTED_EXTENSIONS,
  PARSER_VERSION,
} from './types'
import { parseDXFFileContent } from './parseDXF'
import { parsePDFContent } from './parsePDF'
import { parseGLTFFile, parseOBJFile } from './parse3D'
import { parseBOQSpreadsheet } from './parseBOQ'
import { parseIFCFile } from './parseIFC'
import { parseImageFile } from './parseImage'

export interface RouteFileOptions {
  file: File
}

export function getFileType(filename: string): ParsedInputType {
  const ext = filename.toLowerCase().split('.').pop() || ''
  
  for (const [type, extensions] of Object.entries(SUPPORTED_EXTENSIONS)) {
    if (extensions.includes(ext)) {
      return type as ParsedInputType
    }
  }
  
  return 'UNKNOWN'
}

export function validateFile(file: File): { valid: boolean; error?: string } {
  if (file.size > MAX_FILE_SIZE) {
    return { valid: false, error: `File too large. Max size is ${MAX_FILE_SIZE / 1024 / 1024}MB` }
  }
  
  const type = getFileType(file.name)
  if (type === 'UNKNOWN') {
    return { valid: false, error: 'Unsupported file format' }
  }
  
  return { valid: true }
}

export async function routeFile(options: RouteFileOptions): Promise<ParsedInput> {
  const { file } = options
  const type = getFileType(file.name)
  
  const baseResult: ParsedInput = {
    type,
    sourceFileName: file.name,
    sourceFileSize: file.size,
    sourceFileLastModified: file.lastModified,
    parsedAt: new Date().toISOString(),
    version: PARSER_VERSION,
    errors: [],
    warnings: [],
    confidence: 0,
  }
  
  try {
    switch (type) {
      case 'DXF':
        return await parseDXF(file, baseResult)
      case 'DWG':
        return await parseDWG(file, baseResult)
      case 'IFC':
        return await parseIFC(file, baseResult)
      case 'PDF':
        return await parsePDF(file, baseResult)
      case 'IMAGE':
        return await parseImage(file, baseResult)
      case 'GLTF':
        return await parseGLTF(file, baseResult)
      case 'OBJ':
        return await parseOBJ(file, baseResult)
      case 'BOQ':
        return await parseBOQ(file, baseResult)
      default: {
        // Name the unsupported format honestly instead of a generic failure.
        const ext = file.name.toLowerCase().split('.').pop() ?? ''
        const reason = ext === 'gpkg'
          ? 'GeoPackage (.gpkg) import is not supported. Export the layer as GeoJSON or Shapefile.'
          : ext === 'las' || ext === 'laz'
            ? 'LAS/LAZ point clouds are handled by the dedicated point-cloud import, not this file router.'
            : null
        return { ...baseResult, errors: [reason ?? 'Unknown file type'] }
      }
    }
  } catch (error) {
    return {
      ...baseResult,
      errors: [error instanceof Error ? error.message : 'Parse failed'],
    }
  }
}

async function parseDXF(file: File, _base: ParsedInput): Promise<ParsedInput> {
  const content = await file.text()
  return await parseDXFFileContent(content, file.name)
}

async function parseDWG(file: File, base: ParsedInput): Promise<ParsedInput> {
  try {
    const { convertDWGtoDXF } = await import('@/lib/importers/parsers/dwg')
    const dxfContent = await convertDWGtoDXF(file)
    const result = await parseDXFFileContent(dxfContent, file.name)
    // Update the base type to reflect it came from DWG but was parsed as DXF
    return { ...result, type: 'DWG' }
  } catch (err: unknown) {
    return {
      ...base,
      errors: [`DWG conversion failed: ${err instanceof Error ? err.message : 'Unknown converter error'}`],
    }
  }
}

async function parseIFC(file: File, base: ParsedInput): Promise<ParsedInput> {
  return await parseIFCFile(file, base)
}

async function parsePDF(file: File, _base: ParsedInput): Promise<ParsedInput> {
  return await parsePDFContent(file)
}

async function parseImage(file: File, base: ParsedInput): Promise<ParsedInput> {
  return await parseImageFile(file, base)
}

async function parseGLTF(file: File, _base: ParsedInput): Promise<ParsedInput> {
  return await parseGLTFFile(file)
}

async function parseOBJ(file: File, _base: ParsedInput): Promise<ParsedInput> {
  return await parseOBJFile(file)
}

async function parseBOQ(file: File, _base: ParsedInput): Promise<ParsedInput> {
  return await parseBOQSpreadsheet(file)
}

export function calculateConfidence(data: ExtractedBuildingData): number {
  let score = 0.5

  if (data.walls.length > 0) score += 0.15
  if (data.rooms.length > 0) score += 0.15
  if (data.annotations.length > 0) score += 0.1
  if (data.metadata.projectName) score += 0.05
  if (data.metadata.scale) score += 0.05

  return Math.min(1, score)
}
