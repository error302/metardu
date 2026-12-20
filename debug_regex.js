const s = require('fs').readFileSync('C:\\Users\\user\\Desktop\\METARDU\\src\\lib\\import\\__tests__\\kmlGpxImport.test.ts','utf8')
const m = s.match(/const GPX_FIXTURE = `([\s\S]*?)`\n/)
const xml = m[1]
console.log('rte matches:', (xml.match(/<rte\b[\s\S]*?<\/rte>/gi) || []).length)
console.log('trk matches:', (xml.match(/<trk\b[\s\S]*?<\/trk>/gi) || []).length)
console.log('rtept matches:', (xml.match(/<rtept\b[\s\S]*?<\/rtept>/gi) || []).length)
console.log('trkpt closed matches:', (xml.match(/<trkpt\b[\s\S]*?<\/trkpt>/gi) || []).length)
console.log('trkpt selfclose:', (xml.match(/<trkpt\b[^>]\/>/gi) || []).length)
