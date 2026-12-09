// Draft watermarking for export artifacts (SW-006).
//
// A draft export is a working document for the surveyor's own review. It is
// never a deliverable and never a statutory submission, so the artifact
// itself must say so — a watermark in the filename or an HTTP header is not
// enough once the file has been copied, emailed or opened in another tool.
//
// Each format carries the notice in the place its own readers look:
//   - GeoJSON: a foreign member on the FeatureCollection (RFC 7946 allows
//     foreign members and strict readers ignore them);
//   - LandXML: an XML comment immediately inside the root element;
//   - DXF: a TEXT entity on a dedicated DRAFT_REFERENCE layer, written by
//     the DXF generator itself so the file stays structurally valid.
//
// A coordinate schedule (CSV) has no place to carry an unambiguous in-file
// notice without corrupting a machine-readable interchange file, so no CSV
// draft is offered.

/** The notice that must appear on every draft artifact. */
export const DRAFT_EXPORT_NOTICE =
  'DRAFT — working document for professional review. Not a deliverable, not a certified result, and not valid for submission.'

/** Formats whose artifact can carry an unambiguous in-file draft notice. */
export const DRAFT_WATERMARKABLE_FORMATS = ['dxf', 'geojson', 'landxml'] as const

export type DraftWatermarkableFormat = (typeof DRAFT_WATERMARKABLE_FORMATS)[number]

/** True when a draft of this format can be watermarked inside the artifact. */
export function supportsDraftWatermark(format: string): format is DraftWatermarkableFormat {
  return (DRAFT_WATERMARKABLE_FORMATS as readonly string[]).includes(format)
}

/** The message shown when a format cannot carry an in-file draft watermark. */
export const DRAFT_UNSUPPORTED_MESSAGE =
  'A draft copy cannot be produced for this format because the file cannot carry an in-file draft watermark without breaking its structure. Use LandXML or DXF for a watermarked working copy, or resolve the blockers to issue the final file.'

/** XML forbids "--" inside a comment and a trailing "-". */
function toXmlCommentText(notice: string): string {
  return notice.replace(/--+/g, '—').replace(/-$/, '')
}

/**
 * Add the draft notice to a GeoJSON document as a foreign member.
 * The result stays valid JSON and a strict RFC 7946 reader ignores it.
 */
export function watermarkGeoJSONDraft(content: string): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(content)
  } catch {
    throw new Error('The GeoJSON draft could not be watermarked because the document is not valid JSON.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('The GeoJSON draft could not be watermarked because the document is not a GeoJSON object.')
  }
  const document = parsed as Record<string, unknown>
  return JSON.stringify(
    {
      ...document,
      metardu_draft: {
        status: 'DRAFT',
        notice: DRAFT_EXPORT_NOTICE,
      },
    },
    null,
    2,
  )
}

/**
 * Add the draft notice to a LandXML document as an XML comment inside the
 * root element. The document stays schema-shaped: a comment is ignored by
 * every conforming parser.
 */
export function watermarkLandXMLDraft(content: string): string {
  const comment = `<!-- ${toXmlCommentText(DRAFT_EXPORT_NOTICE)} -->`
  const rootIndex = content.indexOf('<LandXML')
  if (rootIndex !== -1) {
    const openEnd = content.indexOf('>', rootIndex)
    if (openEnd !== -1 && content[openEnd - 1] !== '/') {
      return `${content.slice(0, openEnd + 1)}\n  ${comment}${content.slice(openEnd + 1)}`
    }
  }
  // No usable root element: place the comment after the XML declaration so
  // the declaration stays the first thing in the file.
  const declarationEnd = content.indexOf('?>')
  if (declarationEnd !== -1) {
    const insertAt = declarationEnd + 2
    return `${content.slice(0, insertAt)}\n${comment}${content.slice(insertAt)}`
  }
  return `${comment}\n${content}`
}
