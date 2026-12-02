// Which driver setting does each EPIJ_ option turn into?
const conv = bin('epson:EPConvertManager').arch('arm64')
const pairs = conv.data('CERCMUIDataConverter::sUIDataConvertOptionTable')
const setup = conv.fn('CERCMUIDataConverter::OnSetupFilterParameter')
const convert = conv.fn('CERCMUIDataConverter::ConvertFilterParameterValue')

// the loop goes on until it has handled the row that starts at this position
const last = Number(/!= (\d{4})$/.exec(setup.branches().pick('condition').run().find(c => /!= \d{4}$/.test(c)))[1])
const rows = pairs.array(struct({ option: t.cfstr, setting: t.cfstr }), { bytes: last + 16 })

report({
  table: pairs.address(),
  count: rows.count(),
  ink: rows.where(r => r.option.eq('EPIJ_Ink_')).one(),
  abwp: rows.where(r => r.setting.startsWith('ABWP')),
  special: convert.calls(code.call('CCFString::IsEqual', v.any, $.name)).select(m => m.name.string()),
  same_converter: [ 'CERCMUIDataConverter', 'CERCMPDFToESCPFilterUIDataConverter' ].map(c => conv.cls(c).vtable().slot(0x60)),
  value_call: setup.calls(code.vcall(0x60)).count(),
  // without one of the special names, the value is left alone
  writes: convert.find(code.store(v.arg(2), $.value)).count(),
})
