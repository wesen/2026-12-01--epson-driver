// Epson's driver can write a debug log of each command. Its column names are Epson's own field names.
// Do the number of names and the number of values agree?
const { frame, log_columns } = require('./lib/epson')

const lib = bin('epson:ESCPLib').arch('arm64')
const table = cls => {
  const c = log_columns(lib, cls)
  const f = frame(lib, cls)
  return { command: `${f.class}-${f.name}`, length: f.length, names: c.names, offsets: c.ids.map(id => id - f.header),
    same_count: c.names.length === c.ids.length }
}
report([ 'CESCPRPrintQuality', 'CESCPRPageQuality', 'CESCPRABWPSetting' ].map(table))
