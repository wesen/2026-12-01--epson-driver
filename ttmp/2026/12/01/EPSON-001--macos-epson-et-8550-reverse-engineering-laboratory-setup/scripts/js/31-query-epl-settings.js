// What does Print Layout's engine say the printer can do? It answers; it does not print.
const resolution = param.slider('resolution', { value: 360, min: 1, label: 'Resolution (dpi)' })
const media = param.slider('media', { value: -1, min: -1, label: 'Epson paper number, or -1 to skip the paper question' })

report({
  settings: oracle.engine('settings', { resolution, changed: 0 }).ask(),
  paper: media < 0 ? 'not asked' : oracle.engine('media', { media }).ask(),
})
