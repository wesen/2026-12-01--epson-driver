// Do Epson's Linux filter sources pass brightness, contrast and saturation into the job?
const root = param.text('root', { value: 'upstream/epson-inkjet-printer-escpr2/src' })
const wrapper = doc.text(root + '/wrapper.c')
const filter = doc.text(root + '/filter.c')

const control = name => {
  const field = name.toLowerCase()
  return {
    cups_option: wrapper.has(new RegExp(`cupsGetOption\\s*\\(\\s*"${name}"`)),
    job_attribute: filter.has(new RegExp(`jobAttr\\.${field}\\s*=\\s*atoi\\s*\\(\\s*${field}\\s*\\)`)),
  }
}
report({
  controls: { Brightness: control('Brightness'), Contrast: control('Contrast'), Saturation: control('Saturation') },
  job_attribute_handoff: filter.has(/SetupJobAttrib\s*\(\s*&jobAttr\s*\)/),
})
