import {render,screen,fireEvent} from '@testing-library/react'
import {ProjectParcelReview} from './ParcelPlanExport'
import {downloadCSV} from '@/lib/export/helpers'

jest.mock('@/lib/export/helpers',()=>{
  const actual=jest.requireActual<typeof import('@/lib/export/helpers')>('@/lib/export/helpers')
  return {...actual,downloadCSV:jest.fn()}
})

const fixtureCrs='EPSG:32737'

it('requires declared grid coordinates and exports four matching plots from the adjusted boundary',async()=>{
  const stations=[[0,0],[60,0],[60,40],[0,40]].map(([adjustedEasting,adjustedNorthing])=>({adjustedEasting:500000+adjustedEasting,adjustedNorthing:9600000+adjustedNorthing}))
  const reference={code:fixtureCrs,name:'Synthetic',source:'declared',hemisphere:'S',distanceMode:'grid',verticalDatum:null} as const
  const view=render(<ProjectParcelReview stations={stations} job="A" reference={{...reference,distanceMode:'ground'}} />)
  expect(screen.queryByText('Boundary CSV')).toBeNull()
  view.rerender(<ProjectParcelReview stations={stations} job="A" reference={reference} />)
  fireEvent.click(screen.getByText(/Cadastral deliverables/))
  fireEvent.change(screen.getByLabelText('Plots'),{target:{value:'4'}})
  fireEvent.click(screen.getByText('Boundary CSV'))
  expect(await screen.findByText(/600.0000 m² each/)).toBeTruthy()
  expect(downloadCSV).toHaveBeenCalledWith(expect.stringContaining('600.0000'),'parcel-review-4.csv')
})
