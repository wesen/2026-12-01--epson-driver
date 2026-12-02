// Is Print Layout's grayscale exactly "30% red, 59% green, 11% blue"? Prove it, then ask the real program.
const { gray } = require('./lib/gray')
const inside = bin('epson:NativeEngine').fn('ColorChange::GetAppliedGrayScaleImpl')
  .summarize(f => f.out(2, { bytes: 4 }), { inputs: { rgb: v.field(v.arg(1), 0) } })

report({
  proved: inside.equals(gray),
  tested: gray.against(oracle.color('grayscale')).samples(2048, { seeds: [8675309, 314159] }),
})
