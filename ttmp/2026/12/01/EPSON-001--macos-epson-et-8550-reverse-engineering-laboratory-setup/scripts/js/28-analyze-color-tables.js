// What do the ET-8550's own tables say about color modes, halftones and print quality?
const ppd = doc.ppd('epson:ppd')
const table = doc.plist('epson:ConvertTable')
const control = doc.plist('epson:ticket').at('IDInfo', '@ColorControl')

const pickKeys = (o, keys) => Object.fromEntries(keys.filter(k => o && k in o).map(k => [k, o[k]]))
const rules = (name, wanted, when, sets) => table.at(name, 'ConvertTable').rows().run()
  .map((r, index) => ({ index, m: r.MatchingParam, s: r.ConvertParam && r.ConvertParam.SetParam }))
  .filter(r => r.m && r.s && wanted.some(k => k in r.s))
  .map(r => ({ index: r.index, when: when ? pickKeys(r.m, when) : r.m, sets: pickKeys(r.s, sets) }))
const labels = option => ppd.choices(option).keyBy('value', 'label')

report({
  ticket: { item: control.value('ItemID'), bytes: control.value('ByteLength'),
    values: { EPIJ_CMat: control.at('OptionID').value('EPIJ_CMat'), EPIJ_CCor: control.at('OptionID').value('EPIJ_CCor') } },
  color_controls: Object.fromEntries(['EPIJ_CMat', 'EPIJ_CCor', 'EPIJ_Gamm', 'EPIJ_UEpL', 'EPIJ_ERGB', 'EPIJ_IkDt'].map(o => [o, labels(o)])),
  printing_controls: Object.fromEntries(['EPIJ_Medi', 'EPIJ_Qual', 'EPIJ_Ink_'].map(o => [o, labels(o)])),
  halftone_rules: rules('HT_Intent', ['HalftoneIntent', 'HalftoneGamma'], null, ['HalftoneIntent', 'HalftoneGamma', 'HalftoneIntent2', 'OSCmmType']),
  printing_mode_rules: rules('PrintingMode', ['PrintQuality'], ['MediaID', 'QualityID', 'ColorID'], ['PrintQuality', 'HighSpeed', 'NonSkew']),
})
