// If Advanced B&W (color type 2) is chosen in a copy of the app's settings, what does the engine answer?
const normal = oracle.engine('settings', { resolution: 360, changed: 6 }).ask()
const abw = oracle.engine('settings', { resolution: 360, changed: 6, set: { JKEY_PAGE_COLOR_TYPE: 2 } }).ask()
report({ normal, abw })
