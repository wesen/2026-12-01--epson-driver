// Who makes the private CopyMode setting, and can a plain print option set it?
const { epson, entry } = require('./lib/epson')

const conv = bin('epson:EPConvertManager').arch('arm64').use(epson)
const make = conv.fn('CERCMCopyMode::OnConvertCopySetting')
const force = conv.fn('CERCMRasterToESCPFilterConvertManagerSystem::UpdateCopyMode')
const give = conv.fn('CERCMGetFilterParameter::OnOperation')
const reads = f => f.calls(code.call('CCFDictionary::GetValue', v.any, $.key)).select(m => m.key.string())
const forced = force.calls(code.call('SetValue', v.any, 'CopyMode', $.value))

report({
  producer: { writes: make.calls(code.call('SetValue', v.any, 'CopyMode')).select(m => m.name), reads: reads(make) },
  forced: {
    value: forced.select(m => m.value.constant()).one(),
    reads: reads(force),
    by_collate: force.summarize(f => f.call('SetValue').arg(2), { inputs: { Collate: entry('Collate') } }).over({ Collate: [0, 1] }),
    conditions: forced.one().guard(),
  },
  // the filter gets a copy of the converter's own settings
  handoff: give.find(code.call('CFDictionaryCreateCopy', v.any, v.result(code.call('GetCUPSPrintingDataRef')))).count(),
  handoff_call: give.calls(code.call('CFDictionaryCreateCopy', $.a, $.b)).select(m => ({ a: m.a.text(), b: m.b.text() })),
})
