// Epson's grayscale recipe: 30% red, 59% green, 11% blue, rounded down.
const gray = sym.fn({ rgb: 24 }, c => {
  const r = c.rgb.shr(16), g = c.rgb.shr(8).and(255), b = c.rgb.and(255)
  return r.mul(30).add(g.mul(59)).add(b.mul(11)).div(100).mul(0x010101)
})
// the same for one plain number
const level = rgb => Math.floor((30 * (rgb >> 16) + 59 * ((rgb >> 8) & 255) + 11 * (rgb & 255)) / 100)
module.exports = { gray, level }
