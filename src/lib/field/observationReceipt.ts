import { z } from 'zod'
import { canonicalJson } from '@/lib/provenance/canonicalJson'

const legacyRecoveryReview=z.object({version:z.literal('unknown-author-v1'),reviewedBy:z.string().guid(),reviewedAt:z.string().datetime({offset:true}),sourceHash:z.string().regex(/^[a-f0-9]{64}$/),capturedBy:z.null()})
const supersession=z.object({at:z.string().datetime({offset:true}),by:z.string().min(1),reason:z.string().min(1)})
const receipt=z.object({ok:z.literal(true),id:z.string(),observationId:z.string().guid(),batchId:z.string().guid(),inputHash:z.string().regex(/^[a-f0-9]{64}$/),fieldVerified:z.literal(false),replayed:z.boolean(),legacyRecoveryReview:legacyRecoveryReview.optional(),supersession:supersession.optional()})
export type FieldObservationDeliveryReceipt=z.infer<typeof receipt>
const storedRecord=z.object({id:z.string().guid()}).passthrough()
export function hasStoredFieldAcknowledgement(value:unknown,expected:Record<string,string>):boolean{
  const parsed=storedRecord.safeParse(value)
  return parsed.success&&Object.entries(expected).every(([key,item])=>parsed.data[key]===item)
}
/** A successful HTTP status alone is not a delivery acknowledgement. */
export function acknowledgeFieldObservation(value:unknown,clientId:string,expectedInputHash:string){
  const parsed=receipt.safeParse(value)
  if(!parsed.success||parsed.data.id!==clientId||parsed.data.inputHash!==expectedInputHash)throw new Error('The server did not acknowledge this exact raw observation. The device copy is still pending.')
  return parsed.data
}

export function offlineObservationSource(input:Record<string,unknown>):Record<string,unknown>{
  return Object.fromEntries(Object.entries(input).filter(([key])=>!['syncedAt','synced','syncError','updated_at','deliveryReceipt','deliveryRetry','supersededAt','supersededBy','supersessionReason','legacyReview'].includes(key)))
}
export async function hasAcknowledgedFieldObservation(input:{id:string;syncedAt?:string|null;deliveryReceipt?:unknown;supersededAt?:string;supersededBy?:string;supersessionReason?:string}):Promise<boolean>{
  if(!input.syncedAt||!Number.isFinite(Date.parse(input.syncedAt)))return false
  try{
    const parsed=acknowledgeFieldObservation(input.deliveryReceipt,input.id,await observationDeliveryHash(input as unknown as Record<string,unknown>))
    const hasLocalSupersession=input.supersededAt!==undefined||input.supersededBy!==undefined||input.supersessionReason!==undefined
    const local=hasLocalSupersession?supersession.safeParse({at:input.supersededAt,by:input.supersededBy,reason:input.supersessionReason}):null
    if(hasLocalSupersession&&!local?.success)return false
    const current=local?.success?local.data:null
    const acknowledged=parsed.supersession??null
    return JSON.stringify(current)===JSON.stringify(acknowledged)
  }
  catch{return false}
}
export async function observationDeliveryHash(input:Record<string,unknown>):Promise<string>{
  const text=canonicalJson(JSON.parse(JSON.stringify(offlineObservationSource(input))))
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('')
}
