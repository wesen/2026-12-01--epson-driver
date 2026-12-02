// Shared parts for questions about Epson's driver.

// The value a setting has after the driver looked it up.
const setting = key => v.out(code.call('CSettingManager::GetData', v.any, key), 2)
const entry = key => v.out(code.call('CCFDictionary::GetValue', v.any, key), 2)
const looked_up = [[v.result(code.call('CSettingManager::GetData')), 0]]   // the look-up worked

const epson = fragment('epson', { setting, entry, looked_up }).extend('Function', {
  // the settings a function reads, in order
  settings: f => f.calls(code.call('CSettingManager::GetData', v.any, $.key)).select(m => m.key.string()),
  // the values it puts into a command
  puts: f => f.calls(code.call('Set*Parameter', v.any, $.id, $.value))
    .select(m => ({ id: m.id.constant(), call: m.name, value: m.value.text() })),
  // the settings a function stores in a dictionary
  stores: f => f.calls(code.call('CCFMutableDictionary::SetValue', v.any, $.key, $.value))
    .select(m => ({ key: m.key.string(), call: m.name, value: m.value.text() })),
  // what one setting becomes inside the command
  turns: (f, key, values, options = {}) => f.summarize(g => g.call('Set*Parameter', options).arg(2), {
    inputs: { value: setting(key) }, assume: looked_up }).over({ value: values }),
})

// A command's letter, name and data length, as set up by its class.
const frame = (lib, cls) => {
  const f = lib.fn(cls + '::InitializeClass')
  const arg = name => f.calls(code.call(name, v.any, $.x)).select(m => ({ x: m.x })).one().pick('x')
  const [size, length] = [arg('CCommand::Create').run(), arg('SetESCPRParameterLength').run()]
  return { class: arg('SetESCPRClass').run(), name: arg('SetESCPRCommandName').run(), length, header: size - length }
}

// Epson's own debug log: the column names, and the values it writes, in order.
const log_columns = (lib, cls) => {
  const f = lib.fn(cls + '::WriteCommandParam')
  const text = f.calls(code.call('CreateLogFile', v.any, v.any, $.file, $.columns)).select(m => m.columns.string()).one().run()
  return {
    names: text.trim().split('\t').map(x => x.replace(/[[\]]/g, '')).slice(1),     // the first one is the length
    ids: f.calls(code.call('GetESCPRParameter', v.any, $.id)).select(m => m.id.constant()).run(),
  }
}

// The width of a command value comes from the C++ type of the call.
const widths = { 'unsigned char': 'u8', 'signed char': 'i8', 'unsigned short': 'u16be', 'short': 'i16be', 'int': 'i32be', 'unsigned int': 'u32be' }
const width = call => {
  const type = /, ([a-z ]+)\)$/.exec(call)
  return type && widths[type[1]] || 'unknown'
}

// How to read a value of one width.
const as = w => ({ bytes: { '8': 1, '16': 2, '32': 4 }[/\d+/.exec(w)[0]], signed: w[0] === 'i' })

module.exports = { epson, setting, entry, looked_up, frame, log_columns, width, as }
