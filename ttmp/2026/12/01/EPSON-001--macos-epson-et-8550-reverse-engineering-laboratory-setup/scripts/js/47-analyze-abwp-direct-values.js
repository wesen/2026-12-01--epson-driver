// The five plain Advanced B&W sliders, followed from Print Layout to the printer command.
const { epson } = require('./lib/epson')

const app = bin('epson:NativeEngine').arch('x86_64')
const pic = bin('epson:PIC3').arch('x86_64')
const conv = bin('epson:EPConvertManager').arch('arm64')
const lib = bin('epson:ESCPLib').arch('arm64').use(epson)
const letters = n => [24, 16, 8, 0].map(s => String.fromCharCode((n >> s) & 255)).join('')

const set = app.fn('EPPI::Printer::SetABWPSetting')
const factory = pic.fn('CCacaoExtendedSetting::CreateCacaoExtendedSetting')
// the app's Advanced B&W switch (field 0x50) is on, and no step fails
const worked = [[v.field(v.arg(1), 0x50), 1], [v.result(code.call('SetABWPToneSetting')), 1], [v.result(code.call('SetABWPHighlightPointShiftSetting')), 1], [v.result(code.vcall(0x40)), 0]]
const fine = out => out && out.either ? out.either.filter(x => x !== 'throws')[0] : out      // the result when nothing fails

const numbers = set.calls(code.vcall(0x40, v.any, $.id)).select(m => m.id.constant()).limit(5).run()
const pairs = conv.data('CERCMUIDataConverter::sUIDataConvertOptionTable').array(struct({ option: t.cfstr, setting: t.cfstr }), { count: 187 })
const writers = lib.fns('CESCPRABWPSetting::Set*')
  .flatMap(f => f.find(code.call('SetESCPRParameter', v.any, $.id, v.contains(v.out(code.call('CSettingManager::GetData', v.any, $.key), 2)))))
  .select(m => ({ setting: m.key.string(), parameter: m.id.constant() }))

// Which field of the app's settings is sent with this number?
const field = (index, offset) => {
  const row = set.summarize(f => f.vcall(0x40, { index }).arg(2).deref(8), { inputs: { x: v.field(v.arg(1), offset) }, assume: worked })
    .over({ x: [1234] }).one().pick('output').run()
  return fine(row) === 1234
}
const fields = [0x20, 0x28, 0x30, 0x38, 0x40]

report(numbers.map((id, index) => {
  const ctor = factory.calls(code.call('*::CCacaoExtended*', v.any, id)).where(m => m.name.includes('ABWP')).pick('name').one().run()
  const cls = ctor.split('::')[0]
  const option = 'EPIJ_' + letters(pic.fn(ctor.includes('(') ? ctor : cls + '::' + cls).find(code.store(v.op('add', v.arg(0), 272), $.value))
    .select(m => m.value.constant()).one().run())
  const setting = pairs.where(r => r.option.eq(option)).one().pick('setting').run()
  return {
    app_field: fields.filter(o => { try { return field(index, o) } catch (e) { if (/never read/.test(e.message)) return false; throw e } }).map(o => '0x' + o.toString(16)),
    number: id, class: cls, option, setting,
    parameter: writers.where(w => w.setting.eq(setting)).one().pick('parameter').run(),
    sent_as_is: pic.cls(cls).vtable().slot(0x28).run().startsWith('CCacaoExtendedDirectValSetting::SetPICData'),
  }
}))
