// In which order are the ET-8550's commands sent, and when is the Advanced B&W command sent?
const { setting } = require('./lib/epson')

const lib = bin('epson:ESCPLib').arch('arm64')
const cls = lib.cls('CConsumerESCPRLv5CommandManager')
const table = cls.vtable()
const order = name => cls.fn(name).calls().where(m => m.slot.ne(null)).resolve(table).select(m => ({ slot: m.slot, sends: m.name }))
const abw = lib.fn('CConsumerESCPRLv1CommandManager::SendABWPSettingCommand')

report({
  vtable: table.address(),
  job: order('SendJobInitializeCommand'),
  page: order('SendPageInitializeCommand'),
  abw_sent: abw.summarize(f => f.call('CIOManager::SendCommand').reached(), {
    inputs: { ColorID: setting('ColorID') },
    assume: [[v.result(code.call('CSettingManager::GetData')), 0], [v.result(code.call('CESCPRABWPSetting::OnInitialize')), 0]],
  }).over({ ColorID: [0, 1, 2, 3, 4] }),
})
