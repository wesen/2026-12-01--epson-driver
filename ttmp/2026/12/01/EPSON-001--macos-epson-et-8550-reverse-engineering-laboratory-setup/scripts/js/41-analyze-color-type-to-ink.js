// Print Layout's color type: which ink number does it become, and where is that kept for the driver?


const app = bin('epson:NativeEngine').arch('x86_64')
const key = 'JKEY_PAGE_COLOR_TYPE'
const kept = app.fn('ParameterConditioner::ParsePrintSetting(JsonParameter&, EPPI::CurrentPrinterSettingInfo&)')
  .calls(code.call('ParseInkSetting', v.any, v.any, v.op('add', v.arg(2), $.offset))).select(m => m.offset.constant()).one()
const set = app.fn('CPICPrinterSettingWrapper::SetInkParamToPICDataInf')

report({
  names: 'color type 2 is Advanced B&W Photo (from the saved settings, script 34)',
  ink: app.fn('ParameterConditioner::ParseInkSetting')
    .summarize(f => f.out(2, { float: true }), {
      inputs: { type: v.result(code.call('JsonParameter::GetInt', v.any, key)), other: v.field(v.arg(0), 8, { bytes: 1 }) },
      assume: [[v.result(code.call('JsonParameter::has', v.any, key)), 1]],
    }).over({ type: [1, 2, 3, 4, 5, 6], other: [0, 1] }),
  current_setting_offset: kept,
  pic_value: set.find(code.store(v.op('add', v.arg(2), $.to), v.op('d2i', v.field(v.arg(1), $.from))))
    .select(m => ({ to: m.to.constant() })),
  pic_stores: set.find(code.store(v.op('add', v.arg(2), $.to), $.value)).select(m => ({ to: m.to.constant(), value: m.value.text() })),
})
