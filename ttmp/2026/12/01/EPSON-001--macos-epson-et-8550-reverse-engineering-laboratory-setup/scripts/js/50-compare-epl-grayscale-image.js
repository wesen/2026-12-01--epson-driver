// Does a whole image come out the same as our grayscale recipe, pixel by pixel?
const { level } = require('./lib/gray')
const pixels = oracle.color('grayscale').image({ seed: 271828 }).run()
report({
  pixels: pixels.length,
  colors: new Set(pixels.map(p => p.rgb)).size,
  mismatches: pixels.filter(p => p.output !== level(p.rgb) * 0x010101).length,
})
