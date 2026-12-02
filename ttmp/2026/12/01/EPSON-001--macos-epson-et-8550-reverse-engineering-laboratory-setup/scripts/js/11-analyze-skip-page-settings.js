// Which settings does Epson's filter read while it sets up blank-page skipping,
// and which read was running when the filter crashed?
// Port of 11 (Python). Reads the installed file only. Runs nothing.

const crash = param.slider('crash', { value: 0x3c, min: 0, step: 4, label: 'Crash offset inside the function' })

const reads = bin('epson:rastertoescpII').arch('arm64')
  .fn('CRasterToESCP::InitializeSkipPageSettings')
  .calls(code.call('CCFDictionary::GetValue', $.dict, $.key))
  .select(m => ({
    key: m.key.string(),
    call: m.address,
    returns: m.offset.add(4),        // arm64: the next instruction
  }))

report({
  reads,
  crashed_in: reads.where(r => r.returns.eq(crash)).pick('key'),
})
