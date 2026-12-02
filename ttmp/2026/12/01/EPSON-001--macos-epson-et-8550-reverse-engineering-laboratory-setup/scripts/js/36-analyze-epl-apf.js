// Which photo-enhancement library does the ET-8550 use, and which functions does it offer?
const ppd = doc.ppd('epson:ppd')
const lib = bin('epson:ECXVp').arch('x86_64')
const steps = ['Create', 'CreateJob', 'Init', 'SrcAdd', 'DoSamp', 'DoEnhance', 'DestGet', 'Destroy']
const inner = { create: ['Create', 'NewCPhotoMan'], source_add: ['SrcAdd', 'CPMSrcAdd'], sample: ['DoSamp', 'CPMDoSamp', 'HDR_Samp', 'HDR_CalcParam'],
  enhance: ['DoEnhance', 'CPMDoEnhance'], destination_get: ['DestGet', 'CPMDestGet'], destroy: ['Destroy', 'DelCPhotoMan'] }

report({
  version: ppd.value('EPIJAPFVersion'),
  framework: ppd.value('EPIJAPFFrameworkName'),
  exports: steps.filter(s => lib.exports('*Photo' + s).run().length > 0),
  calls: Object.fromEntries(Object.entries(inner).map(([role, [outer, ...names]]) =>
    [role, names.filter(n => lib.fn('Photo' + outer).calls(code.call('*' + n + '*')).run().length > 0)])),
})
