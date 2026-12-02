// How does a four-letter option number become the text key of a print option?
const opener = bin('epson:EPIJOpener').arch('x86_64')
const set = opener.fn('CDataManager::SetData(unsigned long long, long long)')
const key = opener.fn('CDataManager::DataIDToVendorCupsKeyCFString')
const number = param.slider('number', { value: 0x496e6b5f, min: 0, max: 0xffffffff, label: 'Option number' })

// Run the conversion symbolically, one letter at a time.
const letters = opener.fn('UString::CharCodeToString(unsigned long long, char*)')
const letter = at => letters.summarize(f => f.out(1, { offset: at, bytes: 1 }), { inputs: { code: v.arg(0) }, limits: { turns: 20 } })
  .over({ code: [number] }).one().pick('output').run()
const bytes = [0, 1, 2, 3, 4].map(letter)
const text = String.fromCharCode(...bytes.slice(0, bytes.indexOf(0)))
const prefix = key.calls(code.call('CCFMutableString::Create', v.any, $.text)).select(m => m.text.string()).one().run()

report({
  bytes, prefix,
  key: prefix + text,
  appends_letters: key.find(code.seq(code.call('CharCodeToString', v.arg(0), $.buffer), code.call('Append', v.any, $.buffer))).count(),
  key_from: set.calls(code.call('DataIDToVendorCupsKeyCFString', $.number)).select(m => m.number.text()),
  value_from: set.calls(code.call('CCFString::Create', v.any, $.value)).select(m => m.value.text()),
  value_format: opener.fn('CCFString::Create(long long)').calls(code.vcall(0x80, v.any, $.format, v.arg(1))).select(m => m.format.string()),
  message: set.calls(code.call('SendMessageToEPIJDataManager', v.any, $.id)).select(m => m.id.constant()),
})
