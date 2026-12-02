// How far does Epson's PIC layer carry settings? Does it stop at the Mac's own print session?
const common = bin('epson:PICCommon').arch('arm64')
const pic = bin('epson:PIC3').arch('arm64')
const names = (f, ...patterns) => f.calls(code.either(...patterns.map(p => code.call(p)))).pick('short').unique()
const set = common.fn('CPicCommon::PIC_SetToDriver')
const base = pic.fn('CPICSetting::SyncPICDataWithPrintSessionData')
const cacao = pic.fn('CCacaoPICSetting::SyncPICDataWithPrintSessionData')

report({
  common: {
    api: names(common.fn('PIC_SetToDriver'), 'CPicCommon::PIC_SetToDriver'),
    picks_module: names(set, 'FetchItemPtr'),
    calls_through_pointer: set.calls().where(m => m.name.eq('call through a pointer')).count(),
  },
  pic3: {
    api: names(pic.fn('PIC_SetToDriver'), 'CPic::PIC_SetToDriver'),
    steps: names(pic.fn('CPic::PIC_SetToDriver'), 'CPICSetting::SyncPICDataWithPrintSessionData', 'CPICSetting::ResetPICDataResult'),
  },
  ticket: {
    base_calls_slot: base.calls(code.vcall(0x98, $.object)).select(m => m.object.text()),
    slot_is: pic.cls('CCacaoPICSetting').vtable().slot(0x98),
    cacao: names(cacao, 'CCacaoPICSetting::FindPrintSettingByKeyString', 'CPICDataInfo::GetDataInfo'),
    converter: pic.has('CCacaoPrintSetting::SetToPrintSessionData'),
  },
  setup: {
    resolve: names(pic.fn('CPic::PIC_PrinterSpecifies'), 'CPICSetting::SetupPrinter'),
    context: names(pic.fn('CPICSetting::SetupPrinter'), 'PMCreateSession', 'PMPrinterCreateFromPrinterID', 'CPrinterList::GetCurrentPrinter', 'CPICSetting::SetupPrinterPlugin'),
    plugin: names(pic.fn('CPICSetting::SetupPrinterPlugin'), 'GetPluginName', 'CPrinterPluginAccessor::CPrinterPluginAccessor', 'CCommonPrinterPluginAccessor::CCommonPrinterPluginAccessor'),
  },
  database: {
    lookup: names(pic.fn('GetPluginName'), 'CreatePICPluginModelName', 'CreateMachinePluginURL', 'UFileManager::IsExist'),
    build: names(pic.fn('CCommonPrinterPluginAccessor::BuildDatabase'), 'CFBundleGetBundleWithIdentifier', '*SetupCacaoOpener', '*BuildPrinterInfo', '*BuildCommandList', '*BuildPluginSettingList'),
  },
  // nothing in the facade runs a print itself
  no_print_calls: pic.fn('CPic::PIC_SetToDriver').never(code.either(code.call('*Print*Job*'), code.call('cups*'))),
})
