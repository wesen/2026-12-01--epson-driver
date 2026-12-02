// What default values does Print Layout's own screen code use for Advanced B&W?
// Needs the app's screen code, unpacked with FFDec (see script 35 in Python).
const root = param.file('root', { label: 'Folder with the unpacked scripts' })
const abwp = doc.text(root + '/com/epson/model/vo/AbwpVO.as')
const lut = doc.text(root + '/com/epson/model/proxy/nativeproc/standard/NPOUpdateColorLUTProxy.as')
const names = { CIRCLE_X: 'CircleX', CIRCLE_Y: 'CircleY', GAMMA: 'Gamma', BRIGHTNESS: 'Brightness', CONTRAST: 'Contrast', SHADOW: 'Shadow',
  HIGHLIGHT: 'Highlight', MAX_OD: 'MaxOd', HIGHLIGHT_POINT: 'HighlightPoint', COLORTONING: 'ColorToning' }

report({
  defaults: Object.fromEntries(Object.entries(names).map(([key, field]) =>
    ['JKEY_ABWP_' + key, Number(abwp.capture(new RegExp(`private var m_${field}:int = (-?\\d+);`)).run())])),
  all_keys_sent: Object.keys(names).every(key => abwp.has(`abwpVal[NativeProcDefine.JKEY_ABWP_${key}]`).run()),
  color_list: lut.has('param[NativeProcDefine.JKEY_CONVERT_SRC_COLOR_LIST]'),
  asks_abwp: lut.has('NativeProcDefine.IMAGE_FUNC_GET_ABWPCOLOR'),
  queue: lut.has('param[NativeProcDefine.JKEY_PRINTER_QUEUE_NAME] = _printerProxy.currentPrinter.queueName'),
  srgb: lut.has('param[NativeProcDefine.JKEY_SRGB_MATCHING] = ImageVO.sRGBMatching'),
})
