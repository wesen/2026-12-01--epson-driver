// Do the page command and the job command choose the color plane in the same way?
const { setting, looked_up } = require('./lib/epson')

const lib = bin('epson:ESCPLib').arch('arm64')
const plane = cls => lib.fn(cls + '::SetColorPlane').summarize(f => f.call('SetESCPRParameter').arg(2), {
  inputs: { ColorID: setting('ColorID'), compress: setting('RasterCompressType') }, assume: looked_up })
const [page, job] = [plane('CESCPRPageQuality'), plane('CESCPRPrintQuality')]
const domain = { ColorID: [0, 1, 2, 3], compress: [0, 1, 2, 3] }

report({ same: job.equals(page), page: page.over(domain), job: job.over(domain) })
