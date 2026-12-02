// Which settings fill the q-setq command: at which parameter, how wide, and where in the data?
const { epson, setting, looked_up, frame, log_columns, width } = require('./lib/epson')

const lib = bin('epson:ESCPLib').arch('arm64').use(epson)
const cls = 'CESCPRPrintQuality'
const command = frame(lib, cls)
const columns = log_columns(lib, cls)

const field = method => {
  const f = lib.fn(cls + '::' + method)
  const put = f.puts().one().run()
  return {
    settings: f.settings(), id: put.id, offset: put.id - command.header, width: width(put.call),
    log_name: columns.names[columns.ids.indexOf(put.id)], value: put.value,
  }
}

report({
  command,
  media_type: field('SetMediaTypeID'),
  print_quality: field('SetPrintQuality'),
  color_mono: field('SetColor'),
  color_plane: field('SetColorPlane'),
  palette_size: field('SetPaletteSize'),
  color_mono_table: lib.fn(cls + '::SetColor').turns('ColorID', [0, 1, 2, 3, 4]),
  color_plane_table: lib.fn(cls + '::SetColorPlane')
    .summarize(f => f.call('SetESCPRParameter').arg(2), {
      inputs: { ColorID: setting('ColorID'), compress: setting('RasterCompressType') }, assume: looked_up })
    .over({ ColorID: [0, 1, 3], compress: [0, 1, 2] }),
})
