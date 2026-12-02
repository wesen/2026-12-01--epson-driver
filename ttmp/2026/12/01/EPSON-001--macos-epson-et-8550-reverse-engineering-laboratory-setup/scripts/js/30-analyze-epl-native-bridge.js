// How does Print Layout's engine hand settings to the driver, and which of its color questions stay away from printing?
const app = bin('epson:NativeEngine').arch('x86_64')
const wrapper = 'CPICPrinterSettingWrapper::'

// each setter writes a value and a "this is set" flag
const setter = name => app.fn(wrapper + name).find(code.store(v.op('add', v.arg(2), $.at), $.value))
  .select(m => ({ at: m.at.constant(), value: m.value.text() }))
// what a function names, what it calls, and whether it goes near printing or image files
const question = (name, keys, calls = []) => {
  const f = app.fn(name)
  const strings = f.strings().run()
  return {
    has_keys: keys.map(k => [k, strings.includes(k)]).filter(([, ok]) => ok).length === keys.length,
    missing_calls: calls.filter(c => f.calls(code.call(c)).run().length === 0),
    no_print_call: f.never(code.call('*PrintPage*')),
    no_image_write: f.never(code.call('*WriteDstRawImageToFile*')),
    no_image_path: !strings.includes('JKEY_ORIGINAL_IMAGE_PATH'),
  }
}
const list = ['JKEY_CONVERT_SRC_COLOR_LIST', 'JKEY_CONVERT_DST_COLOR_INFO']
const matched = 'ColorMatchManager::CreateColorMatchedImage'

report({
  bridge: {
    media: setter('SetMediaParamToPICDataInf'),
    ink: setter('SetInkParamToPICDataInf'),
    quality: setter('SetQualityParamToPICDataInf'),
    quality_uses_range: app.fn('PrintSettingCacheAccessor::PrintQualityID').calls(code.either(
      code.call('EPPI::PrinterSettingRangeInfo::PrinterSettingRangeInfo'), code.call('floor'))).pick('short').unique(),
  },
  media_query: question('PrintSetting::GetMediaParam',
    ['JKEY_PRINTER_PIC_FOLDER', 'JKEY_PRINTER_QUEUE_NAME', 'JKEY_PRINTER_MEDIA_ID', 'JKEY_PRINTER_JSON_PATH'],
    ['ParameterSetter::SetMediaParameter', 'JsonParameter::WriteToFile']),
  grayscale: question('ColorChange::GetAppliedGrayScale', [...list, 'JKEY_CONVERT_SRC_COLOR'], ['JsonParameter::GetJSONArray', 'JsonParameter::SetJSONObject']),
  vibrant: question('ColorChange::GetAppliedVibrantColor', [...list, 'JKEY_SRGB_MATCHING'], [matched, 'JsonParameter::SetJSONObject']),
  matching: question('ColorChange::GetAppliedMatchingColor',
    [...list, 'JKEY_CM_OUT_PROFILE_PATH', 'JKEY_CM_RENDERING_INTENT', 'JKEY_DIRECT_INTENT', 'JKEY_SRGB_MATCHING', 'JKEY_CM_BLACKPOINTREVISION'], [matched]),
  abwp: question('ColorChange::GetAppliedABWPColor', ['JKEY_CONVERT_SRC_COLOR_LIST', 'JKEY_CONVERT_SRC_COLOR'], ['ColorChange::GetAppliedABWPColorImpl']),
  abwp_values: app.fn('ColorChange::GetABWPColorInfo').strings().where(s => s.startsWith('JKEY_ABWP')),
  vibrant_image: question('ColorChange::UpdateVibrant',
    ['JKEY_RAW_IMAGE_WIDTH', 'JKEY_RAW_IMAGE_HEIGHT', 'JKEY_PAGE_COLOR_TYPE', 'JKEY_SRGB_MATCHING', 'JKEY_PRINTER_QUEUE_NAME', 'JKEY_EXIF_JSON_PATH'],
    ['ColorChange::CreateSrcImageRep', 'ColorChange::GetEmbededICCProfilePath', 'ColorMatchManager::DetemineCMMSettingsWithApfForPreview',
      'ColorMatchManager::CheckEnableProfiles', 'CacheUtility::GetApfCacheFilePath', 'ColorMatchManager::CreateAPFImage', 'ColorChange::WriteDstRawImageToFile']),
})
