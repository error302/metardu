import type { jsPDF } from 'jspdf'

// Only an authenticated paid response can suppress the default mark.
export async function sheetBrand() {
  if (typeof window === 'undefined') return 'free'
  try {
    const r = await fetch('/api/documents/logo/data', { cache: 'no-store', signal: AbortSignal.timeout(5000) })
    if (r.status === 404 && r.headers.get('X-Company-Branding') === 'empty') return null
    if (!r.ok || r.redirected) return 'free'
    const blob = await r.blob()
    if (!['image/png','image/jpeg','image/svg+xml'].includes(blob.type) || blob.size > 2097152) return 'free'
    const url = URL.createObjectURL(blob)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      const factor = Math.min(800 / img.naturalWidth, 240 / img.naturalHeight)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(img.naturalWidth * factor))
      canvas.height = Math.max(1, Math.round(img.naturalHeight * factor))
      const ctx = canvas.getContext('2d')
      if (!ctx) return 'free'
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
      return { png: canvas.toDataURL(), ratio: canvas.width / canvas.height }
    } finally { URL.revokeObjectURL(url) }
  } catch { return 'free' }
}

export function markSheet(doc: jsPDF, brand: Awaited<ReturnType<typeof sheetBrand>>, x: number, y: number, w = 32, h = 9) {
  if (!brand) return
  if (brand === 'free') {
    doc.setFontSize(9).text('METARDU', x, y + h/2 + 1)
    return
  }
  const width = Math.min(w, h * brand.ratio)
  const height = width / brand.ratio
  doc.setFillColor(255,255,255).rect(x,y,w,h,'F')
  doc.addImage(brand.png, 'PNG', x+(w-width)/2, y+(h-height)/2, width, height)
}
