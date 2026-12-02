// When does the converter switch a job to Advanced B&W (ColorID 3), and does the ET-8550 allow it?
const { epson, entry } = require('./lib/epson')

const conv = bin('epson:EPConvertManager').arch('arm64').use(epson)
const convert = conv.fn('CERCMColorMode::OnConvertColorMode')
const flag = conv.fn('CERCMColorMode::IsCopyMonochromeAdjustmentToABWPMode')
const name = flag.calls(code.call('CCFDictionary::GetValue', v.any, $.key)).select(m => m.key.string()).one().run()
const copies = conv.fn('CERCMColorMode::OnConvertColorMode')
  .calls(code.call('CCFMutableDictionary::SetValue', v.any, $.to, v.out(code.call('CCFDictionary::GetValue', v.any, $.from), 2)))

report({
  stores: convert.stores(),
  copies: copies.select(m => ({ from: m.from.string(), to: m.to.string() })),
  color_id: convert.summarize(f => f.call('SetValue(void const*, int)').arg(2), {
    inputs: { intent: entry('HalftoneIntent') },
    assume: [[v.result(code.call('CCFDictionary::GetValue', v.any, 'HalftoneIntent')), 0], [v.result(code.call('IsCopyMonochromeAdjustmentToABWPMode')), 1]],
  }).over({ intent: [0, 6, 7, 8, 14] }),
  machine_flag: name,
  flag_returns: flag.summarize(f => f.ret(), { inputs: { flag: entry(name) },
    assume: [[v.result(code.call('GetGestaltInfo')), 0], [v.result(code.call('CCFDictionary::GetValue')), 0]] }).over({ flag: [0, 1, 2] }),
  flag_in_machine: doc.plist('epson:PrinterInfo').at('GestaltInfo').has(name),
})
