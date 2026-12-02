// Which settings fill the p-setq command: at which parameter, how wide, and where in the data?
const { epson, frame, log_columns, width, as } = require('./lib/epson')

const lib = bin('epson:ESCPLib').arch('arm64').use(epson)
const command = frame(lib, 'CESCPRPageQuality')
const columns = log_columns(lib, 'CESCPRPageQuality')

const field = method => {
  const f = lib.fn('CESCPRPageQuality::' + method)
  const put = f.puts().one().run()
  return {
    settings: f.settings(), id: put.id, offset: put.id - command.header, width: width(put.call),
    log_name: columns.names[columns.ids.indexOf(put.id)],
    sample: f.turns(f.settings().one().run(), [0, 1, 100, -1], as(width(put.call))).pick('output'),
  }
}
report({ command, lut: field('SetLUT'), gamma_correct: field('SetGammaCorrect'), print_duty: field('SetPrintDuty') })
