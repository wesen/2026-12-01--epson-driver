// Tint (Horizontal, Vertical) and Highlight Point Shift, from Print Layout to the printer command.
const { epson } = require('./lib/epson')
const app = bin('epson:NativeEngine').arch('x86_64')
const pic = bin('epson:PIC3').arch('x86_64')
const lib = bin('epson:ESCPLib').arch('arm64').use(epson)
const letters = n => [24, 16, 8, 0].map(s => String.fromCharCode((n >> s) & 255)).join('')
const option = c => letters(pic.fn(c + '::' + c).find(code.store(v.op('add', v.arg(0), 272), $.v)).select(m => m.v.constant()).one().run())

report({
  options: ['ColorCircleHorizontal', 'ColorCircleVertical', 'HLPS'].map(c => ({ [c]: option('CCacaoExtendedABWP' + c) })),
  tint_is_sent_as_is: lib.fn('CESCPRABWPSetting::SetColorCircle').puts(),
  app_to_list: app.fn('EPPI::Printer::SetABWPHighlightPointShiftSetting')
    .summarize(f => f.vcall(0x40).arg(2).deref(8), { inputs: { app: v.arg(1) } }).over({ app: [0, 1, 2] }),
  list_to_option: pic.data('kHilightPointShiftTable').array(struct({ option: t.i64, list: t.i32, pad: t.pad(4) }), { until: r => r.list.eq(-1) }),
  final_value: lib.fn('CESCPRABWPSetting::SetHighlightPointShiftMode').puts(),
})
