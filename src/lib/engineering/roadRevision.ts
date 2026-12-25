import type { RoadDesignData } from '@/types/engineering'
import { canonicalJson } from '@/lib/provenance/canonicalJson'
import { sha256Hex } from '@/lib/crypto/sha256'

// The same inputs issue the same revision across every schedule format.
// Never use previously calculated tables as design inputs.
export async function roadRevision(projectId:string,road:RoadDesignData|null,grid:string,height:string|null,distanceMode:string|null) {
  if(!road || !projectId) throw Error('A saved project and road are required.')
  const inputs={...road}
  delete inputs.horizontalAlignment
  delete inputs.verticalAlignment
  delete inputs.earthworksTable
  return sha256Hex(canonicalJson({version:1,projectId,inputs,grid,height,distanceMode}))
}
