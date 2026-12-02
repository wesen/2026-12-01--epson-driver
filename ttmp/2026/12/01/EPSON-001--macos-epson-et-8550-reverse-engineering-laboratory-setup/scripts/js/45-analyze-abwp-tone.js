// What does the B&W Tone menu become, and where does it go in the printer command?
const { epson } = require('./lib/epson')

const conv = bin('epson:EPConvertManager').arch('arm64')
const gamma = bin('epson:ESCPLib').arch('arm64').use(epson).fn('CESCPRABWPSetting::SetGamma')

report({
  tone_to_gamma: conv.fn('CERCMUIDataConverter::ConvertFilterABWPGammaParameterValue')
    .summarize(f => f.out(1), { inputs: { menu: v.field(v.arg(1), 0) } }).over({ menu: [0, 1, 2, 3, 4, 5] }),
  setting: gamma.settings().one(),
  puts: gamma.puts().one(),
  sent: gamma.turns('ABWPGamma', [160, 180, 200, 220, 240]),
})
