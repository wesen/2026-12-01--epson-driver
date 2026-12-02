// Where do the cyan, magenta and yellow sliders go in the S04 command, and how are they changed?
const { epson, width } = require('./lib/epson')

const lib = bin('epson:ESCPLib').arch('arm64').use(epson)
const ticket = doc.plist('epson:ticket').at('IDInfo')

const control = (method, option) => {
  const f = lib.fn('CESCPageS04SetColorControl::' + method)
  const t = ticket.at(option)
  return {
    setting: f.settings().one(),
    parameter: f.puts().one().pick('id'),
    width: width(f.puts().one().run().call),
    sample: f.turns(f.settings().one().run(), [-25, -1, 0, 1, 25], { bytes: 1 }).pick('output'),
    ticket: { item: t.value('ItemID'), bytes: t.value('ByteLength'), base: t.at('OptionID', option).value('0_Base') },
  }
}

report({
  cyan: control('SetRStrength', 'EPIJ_Cyan'),
  magenta: control('SetGStrength', 'EPIJ_Mage'),
  yellow: control('SetBStrength', 'EPIJ_Yell'),
})
