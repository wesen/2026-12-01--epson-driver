// Advanced B&W on a whole image: does every pixel follow the 256-step ramp?
const { level } = require('./lib/gray')
const epson = oracle.color('abwp')
const ramp = epson.ask(Array.from({ length: 256 }, (_, i) => i * 0x010101)).run().map(r => r.output)
const pixels = epson.image({ seed: 271828 }).run()
report({
  pixels: pixels.length,
  colors: new Set(pixels.map(p => p.rgb)).size,
  mismatches: pixels.filter(p => p.output !== ramp[level(p.rgb)]).length,
})
