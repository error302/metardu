import {sheetBrand,markSheet} from './sheetBrand'
import type { jsPDF } from 'jspdf'

it('requires confirmed paid status to omit the free mark and sizes custom logos proportionately',async()=>{
  const original=global.fetch
  const timeout=AbortSignal.timeout
  AbortSignal.timeout=()=>new AbortController().signal
  try {
    const request=jest.fn()
    global.fetch=request
    for(const status of [401,403,404,500]){
      request.mockResolvedValueOnce({status,headers:{get:()=>null}})
      expect(await sheetBrand()).toBe('free')
    }
    request.mockResolvedValueOnce({status:404,headers:{get:()=>'empty'}})
    expect(await sheetBrand()).toBeNull()
    const doc={setFillColor:jest.fn().mockReturnThis(),rect:jest.fn(),addImage:jest.fn(),setFontSize:jest.fn().mockReturnThis(),text:jest.fn()}
    markSheet(doc as unknown as jsPDF,{png:'mock',ratio:2},0,0,32,10)
    expect(doc.addImage).toHaveBeenCalledWith('mock','PNG',6,0,20,10)
    expect(doc.text).not.toHaveBeenCalled()
    markSheet(doc as unknown as jsPDF,'free',0,0)
    expect(doc.text).toHaveBeenCalledTimes(1)
  } finally {global.fetch=original;AbortSignal.timeout=timeout}
})
