// Which command family does the ET-8550 use? Follow the driver's own choice, from the printer's files.
const { setting, looked_up } = require('./lib/epson')

const lib = bin('epson:ESCPLib').arch('arm64')
const large = 'RemoteCommandAttributeLFP'                    // set for large printers only
const info = doc.plist('epson:PrinterInfo')
const type = info.at('CommandInfo').value('CommandType').run()

const choose = lib.fn('CJobManager::InitializeCommandManager')
const short = name => name.split('::')[0]
const managers = choose.calls(code.call('*CommandManager::*CommandManager')).pick('name').unique().run()

// For each manager: the command types that can build it. No large-printer setting.
const table = managers.map(name => ({
  manager: short(name),
  types: choose.summarize(f => f.call(name).reached(), {
    inputs: { CommandType: setting('CommandType') },
    assume: [...looked_up, [v.result(code.call('IsSettingKeyExists', v.any, large)), 0]],
  }).over({ CommandType: [1, 2, 3, 4, 5, 6, 7, 8, 9] }).run()
    .filter(r => JSON.stringify(r.output).includes('"reached"')).map(r => r.CommandType),
}))
const selected = table.filter(r => r.types.includes(type)).map(r => r.manager)
const page = lib.cls(selected[0]).vtable().slot(0x1b8)

report({
  bundle: doc.ppd('epson:ppd').value('EPIJMachineBundleName'),
  command_type: type,
  table,
  selected,
  s04_selected: selected.includes('CESCPageS04CommandManager'),
  large_printer_setting_in_bundle: doc.text('epson:PrinterInfo').has(large),
  page_quality_sender: page,
  builds: lib.fn(page).calls(code.call('CESCPRPageQuality::OnInitialize')).pick('short').unique(),
})
