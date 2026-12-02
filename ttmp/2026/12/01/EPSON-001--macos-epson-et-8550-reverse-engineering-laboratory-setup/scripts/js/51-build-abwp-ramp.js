// Advanced B&W: is the result fully decided by the gray level? Ask for all 256 grays, then check random colors.
const { level } = require('./lib/gray')
const epson = oracle.color('abwp')
const hex = n => n.toString(16).toUpperCase().padStart(6, '0')

const ramp = epson.ask(Array.from({ length: 256 }, (_, i) => i * 0x010101)).run().map(r => r.output)
const misses = seed => epson.samples(2048, seed).run().filter(r => r.output !== ramp[level(r.rgb)]).length

report({
  ramp: ramp.map(hex),
  not_neutral: ramp.filter(n => n !== (n & 255) * 0x010101).length,
  rising: ramp.every((n, i) => i === 0 || (n & 255) >= (ramp[i - 1] & 255)),
  mismatches: { 314159: misses(314159), 8675309: misses(8675309) },
})
