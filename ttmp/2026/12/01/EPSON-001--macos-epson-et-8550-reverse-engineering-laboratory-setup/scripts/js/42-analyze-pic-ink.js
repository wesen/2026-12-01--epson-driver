// The driver's PIC3 part: what does each ink number become as a print option?
const pic = bin('epson:PIC3').arch('x86_64')
const make = pic.fn('CCacaoInkSetting::CreateSettingData')
const worked = [[v.result(code.call('CCacaoPrintSetting::CreateSettingData')), 0]]
const reader = pic.fn('CPICDataInfo::SetDataInfo(PIC_DATAINF const&)')
const item = reader.strings().run().indexOf('Ink')          // items are added in this order
const name = number => [24, 16, 8, 0].map(s => String.fromCharCode((number >> s) & 255)).join('')
const id = make.summarize(f => f.store(v.load(v.arg(3))), { assume: worked }).over({}).one().pick('output').run()
const number = id.either ? id.either.find(x => typeof x === 'number') : id

report({
  option_id: number,
  option: name(number),
  values: make.summarize(f => f.store(v.load(v.arg(4))), { inputs: { ink: v.arg(1) }, assume: worked }).over({ ink: [1, 2, 3, 4, 5, 6] }),
  item,
  // the item that is added: its name, and the first number copied into it
  key: reader.summarize(f => f.call('AddItem', { index: item }).arg(1).deref(8)).over({}).one().pick('output'),
  // put 4 at offset 0x2d0 of the app's data: it must come out as the item's number
  item_number: reader.summarize(f => f.call('AddItem', { index: item }).arg(1).deref(4, { offset: 8 }),
    { inputs: { ink: v.field(v.arg(1), 0x2d0) } }).over({ ink: [4] }),
})
