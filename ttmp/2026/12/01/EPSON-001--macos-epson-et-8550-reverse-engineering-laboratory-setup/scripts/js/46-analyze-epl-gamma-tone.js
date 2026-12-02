// Print Layout's gamma: which tone number does it send, and which print-option tone is that?
const app = bin('epson:NativeEngine').arch('x86_64')
const pic = bin('epson:PIC3').arch('x86_64')
const letters = n => [24, 16, 8, 0].map(s => String.fromCharCode((n >> s) & 255)).join('')

const tone = app.fn('EPPI::Printer::SetABWPToneSetting')
const sent = tone.summarize(f => f.vcall(0x40).arg(2).deref(8), { inputs: { gamma: v.arg(1) } }).over({ gamma: [160, 180, 200, 220, 240] })
const table = pic.data('kToneTable').array(struct({ ppd_tone: t.i64, pic_tone: t.i32, pad: t.pad(4) }), { until: r => r.pic_tone.eq(-1) })
const ctor = pic.fn('CCacaoExtendedABWPTone::CCacaoExtendedABWPTone')
const stores = ctor.find(code.store(v.op('add', v.arg(0), $.at), $.value)).select(m => ({ at: m.at.constant(), value: m.value.constant() }))

report({
  gamma_from: app.fn('EPPI::Printer::SetABWPSetting').calls(code.call('SetABWPToneSetting', v.any, $.value)).select(m => m.value.text()),
  setting_number: tone.calls(code.vcall(0x40, v.any, $.id)).select(m => m.id.constant()),
  sent,
  steps: sent.select(r => ({ gamma: r.gamma, pic_tone: r.output })).join(table, { on: 'pic_tone' }),
  class_uses_this_table: stores.where(r => r.at.eq(264)).one().pick('value').run() === Number(pic.data('kToneTable').address().run()),
  option: letters(stores.where(r => r.at.eq(272)).one().pick('value').run()),
})
