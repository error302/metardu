import { getServerTranslator } from './server'

test('loads the requested locale on the server even before a browser selects it', async () => {
  const arabic = await getServerTranslator('ar')
  const english = await getServerTranslator('en')
  expect(arabic('fieldFinish.title')).toBe('استيراد المسح من الميدان إلى الرسم')
  expect(english('fieldFinish.title')).toBe('Field-to-Finish Import')
  expect(arabic('fieldFinish.title')).not.toBe(english('fieldFinish.title'))
})
