// Which number does Print Layout save for each color mode? Four saved settings files, one change each.
const folder = param.text('folder', { value: 'artifacts/epl-ui-probe/20261201-01' })
const type = name => doc.json(`${folder}/picInfo-${name}.json`).at('JKEY_PRINTER_CURRENTSET').value('JKEY_PAGE_COLOR_TYPE')
const modes = { printer_manages_color: type('before').run(), advanced_black_and_white_photo: type('abwp').run(), use_icc_profile: type('icc').run() }

report({
  modes,
  all_different: new Set(Object.values(modes)).size === 3,
  restored: type('restored').eq(modes.printer_manages_color),
})
