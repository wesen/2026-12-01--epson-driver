// How do the converted settings reach the raster filter's print settings?
const raster = bin('epson:rastertoescpII').arch('arm64')
const create = raster.fn('CRasterDataManager::CreatePrintSetting')
const append = raster.fn('CRasterDataManager::AppendPrintSetting')
const fetch = raster.fn('CERCMConvertManagerSystem::GetCUPSPrintingDataRef')
const ask = raster.fn('CERCMConvertManagerFramework::SendGetFilterParameterMessage')
const get = raster.fn('CRasterDataManager::GetPrintSetting')

report({
  create: create.calls(code.either(code.call('OnInitializeData'), code.call('OnConvertData'), code.call('GetCUPSPrintingDataRef'))).pick('short'),
  // the converted settings are attached to this field of the raster manager
  kept_in: create.calls(code.call('CCFObject::Attach', v.op('add', v.arg(0), $.offset), v.result(code.call('GetCUPSPrintingDataRef'))))
    .select(m => m.offset.constant()).one(),
  returned_from: get.summarize(f => f.ret()).paths(),
  append: append.calls(code.either(code.call('CreateMutableDictionaryCopy'), code.call('CreateDictionaryCopy'), code.vcall(0x18))).pick('short'),
  copied_back_to: append.calls(code.call('CCFDictionary::CreateDictionaryCopy', v.op('add', v.arg(0), $.offset))).select(m => m.offset.constant()).one(),
  fetch: fetch.calls(code.either(code.call('SendGetFilterParameterMessage'), code.call('CFDictionaryCreateMutableCopy'))).pick('short'),
  ask: ask.calls().select(m => ({ name: m.short, a: m.arg(0).text(), b: m.arg(1).text(), c: m.arg(2).text() })),
})
