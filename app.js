import { render, frame, printSize, colors, colorKey, layers, widths, position, point } from './poster.js'
import { save, archive, vector, raster } from './output.js'
import { tiles } from './tiles.js'
import { project } from './geometry.mjs'
const $ = (id) => document.getElementById(id)
const home = { name: 'Vadodara', country: 'India', lat: 22.304, lon: 73.185 }
const fields = [
  'dpi',
  'area',
  'title',
  'subtitle',
  'ratio',
  'format',
  'coords',
  'font',
  'ts',
  'ss',
  'bleed',
]
const defaults = {
  overlays: [],
  tx: 0,
  ty: 0,
  order: layers,
  sizes: {},
  opacity: {},
  fills: ['#e9724c', '#f8ce72', '#c5283d'],
  dpi: 300,
  area: 216,
  title: home.name,
  subtitle: home.country,
  ratio: '3:4',
  format: '',
  coords: true,
  font: 'sans-serif',
  ts: 55,
  ss: 20,
  bleed: false,
  flip: false,
  theme: 0,
  cx: 405,
  cy: 540,
  weight: 1,
  custom: {},
  hidden: [],
  pins: [],
  shape: 'Rectangle',
  hatch: false,
  mosaic: false,
  fade: true,
  pinColor: '#d3472c',
  detail: false,
  terrain: false,
}
const fresh = () => structuredClone(defaults)
let s = fresh(),
  place = home,
  data,
  themes,
  cities,
  busy = false,
  picking = false
const status = (text) => {
  $('status').textContent = text
  if ($('modal').open) $('notice').textContent = text
}
const paper = $('paper')
const ui = document.querySelector('section')
const label = (p) => p.name + ', ' + p.country
const json = async (url, timeout = 30000) => {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout) })
  if (!r.ok) throw Error('Map service unavailable')
  return r.json()
}
function modal(title, html = '') {
  $('modal').className = ''
  if (picking) status('')
  picking = false
  $('modalTitle').textContent = title
  $('body').innerHTML = html
  $('notice').textContent = ''
  if ($('modal').open) $('close').focus()
  else $('modal').showModal()
  $('modal').scrollTop = 0
}
const close = () => $('modal').close()
$('close').onclick = close
function button(parent, text, fn, style = 'alt') {
  const el = document.createElement('button')
  el.className = style
  el.textContent = text
  el.onclick = fn
  parent.append(el)
  return el
}
function group(parent, title, open = false) {
  const el = document.createElement('details'),
    sum = document.createElement('summary')
  sum.textContent = title
  el.open = open
  el.append(sum)
  parent.append(el)
  return el
}
function read(key, fallback = []) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
function store(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    status('Browser storage is full. Download to keep this poster.')
  }
}
function validPlace(p) {
  return (
    p &&
    typeof p.name === 'string' &&
    typeof p.country === 'string' &&
    Number.isFinite(p.lat) &&
    Math.abs(p.lat) < 85 &&
    Number.isFinite(p.lon) &&
    Math.abs(p.lon) <= 180
  )
}
function validated(input) {
  const state = fresh()
  for (const [id, value] of Object.entries(state)) {
    const v = input[id]
    if (typeof value === 'boolean' && typeof v === 'boolean') state[id] = v
    if (typeof value === 'number' && Number.isFinite(v)) {
      const [min, max] = {
        cx: [-5000, 5800],
        cy: [-4000, 5100],
        tx: [-900, 900],
        ty: [-900, 90],
        dpi: [150, 300],
        weight: [0.2, 5],
        theme: [0, themes.length - 1],
      }[id] || [$(id).min, $(id).max]
      state[id] = Math.max(min, Math.min(max, v))
    }
  }
  state.theme = Math.round(state.theme)
  for (const k of ['font', 'ratio', 'format'])
    if (Array.from($(k).options).some((o) => o.value === input[k])) state[k] = input[k]
  for (const k of ['title', 'subtitle'])
    if (typeof input[k] === 'string') state[k] = input[k].slice(0, 60)
  if (['Circle', 'City limits'].includes(input.shape)) state.shape = input.shape
  const color = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
  for (const k of ['bg', 'text', ...layers.map(colorKey)])
    if (color(input.custom?.[k])) state.custom[k] = input.custom[k]
  if (![150, 200, 300].includes(state.dpi)) state.dpi = 300
  if (
    Array.isArray(input.order) &&
    new Set(input.order).size === layers.length &&
    input.order.length === layers.length &&
    input.order.every((k) => layers.includes(k))
  )
    state.order = input.order
  for (const k of layers)
    for (const id of ['sizes', 'opacity']) {
      const v = input[id]?.[k]
      if (Number.isFinite(v)) state[id][k] = Math.max(0, Math.min(id === 'sizes' ? 5 : 1, v))
    }
  if (Array.isArray(input.fills) && input.fills.length && input.fills.every(color))
    state.fills = input.fills.slice(0, 8)
  if (color(input.pinColor)) state.pinColor = input.pinColor
  if (Array.isArray(input.hidden)) state.hidden = layers.filter((k) => input.hidden.includes(k))
  if (Array.isArray(input.overlays)) state.overlays = input.overlays.filter(validPlace).slice(0, 3)
  if (Array.isArray(input.pins))
    state.pins = input.pins
      .filter(
        (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && typeof p.label === 'string',
      )
      .slice(0, 5)
  return state
}
function sync() {
  for (const k of fields) {
    const el = $(k)
    if (el.type === 'checkbox') el.checked = s[k]
    else el.value = s[k]
    if (el.type === 'range') updateTrack(el)
  }
  $('city').value = label(place)
}
function draw() {
  if (!data) return
  const t = themes[s.theme],
    { w, h } = frame(s)
  $('palette').textContent = t.slug === 'default' ? 'PrettyMaps Default' : t.name
  showDistance()
  $('dimensions').textContent = w + ' × ' + h + ' px'
  $('printOptions').hidden = !s.format
  $('bleed').parentElement.hidden = $('dpi').hidden = !printSize(s)
  $('boundaryName').textContent = s.shape === 'City limits' ? data.region || '' : ''
  $('ratio').title = s.format ? 'Select a ratio to switch back to custom size' : ''
  $('format').title = $('format').selectedOptions[0].textContent
  paper.style.setProperty('--ratio', w / h)
  paper.replaceChildren(render(data, place, s, t))
  toolInfo()
  for (const b of $('swatches').children) b.setAttribute('aria-pressed', +b.dataset.id === s.theme)
}
function toggleBusy(value) {
  busy = value
  ui.inert = value
  for (const k of ['reset', 'png', 'svg', 'library']) $(k).disabled = value
}
async function task(fn) {
  if (busy) return
  toggleBusy(true)
  try {
    status('')
    await fn()
  } catch (e) {
    console.warn(e)
    status(e.message || 'Please try again.')
  } finally {
    toggleBusy(false)
    toolInfo()
  }
}
// The sidebar is inert while busy, so a closing dialog cannot return focus itself.
function refocus(id) {
  const at = document.activeElement
  if (!$('modal').open && (at === document.body || $('modal').contains(at))) $(id).focus()
}
function counts() {
  const count = (keys) => keys.reduce((n, k) => n + (data[k]?.split('M').length - 1 || 0), 0)
  $('stats').textContent =
    count(['motorway', 'primary', 'secondary', 'tertiary', 'residential']).toLocaleString() +
    ' road paths · ' +
    count(['water', 'river', 'ocean']) +
    ' water paths'
}
const cache = new Map()
async function mapFor(p, state, progress) {
  const ratio = frame(state).w / frame(state).h
  const wide =
    state.area > 400 ||
    state.area * ratio > 712 ||
    Math.abs(state.cx - 405) + state.area * ratio * 2.5 > 1780 ||
    Math.abs(state.cy - 540) + state.area * 2.5 > 1000
  const nearby =
    p.lat === home.lat &&
    p.lon === home.lon &&
    Math.abs(state.cx - 405) + state.area * ratio * 2.5 < 120 &&
    Math.abs(state.cy - 540) + state.area * 2.5 < 120
  const local = p.lat === home.lat && p.lon === home.lon && !wide && !state.detail
  const height = state.area / 10
  const key =
    nearby && state.detail
      ? 'detail'
      : local
        ? 'home'
        : [p.lat, p.lon, height, ratio, state.cx, state.cy].join(',')
  if (cache.has(key)) return cache.get(key)
  let map
  if (key === 'detail') map = await json('vadodara-detail.json')
  else if (local) map = await json('vadodara.json')
  else {
    try {
      map = await tiles(p, height + 1, ratio, 'map', progress, [state.cx, state.cy])
      if (!map.residential && !map.primary && !map.tertiary && !map.motorway && !map.secondary)
        throw Error('Missing streets')
      map.tiles = true
    } catch {
      progress(0, 0)
      map = await streets(position([state.cx, state.cy], p), height, ratio, p)
    }
  }
  if (key === 'detail') map.bundled = true
  else if (!local) map.loadedHeight = height
  if (cache.size >= 3) cache.delete(cache.keys().next().value)
  cache.set(key, map)
  return map
}
async function streets({ lat, lon }, height, ratio, origin) {
  // Include the widest poster at maximum height, plus a small margin.
  const halfHeight = height / 2
  const y = (halfHeight + 0.4) / 111.32
  const x = (y * ratio) / Math.cos((lat * Math.PI) / 180)
  const bounds = [lat - y, lon - x, lat + y, lon + x].map((v) => v.toFixed(5))
  const query =
    '[out:json][timeout:45][bbox:' +
    bounds +
    '];(way[highway];way[natural=water];way[waterway~"^(river|riverbank)$"];way[leisure=park];way[landuse=grass];);out geom;'
  for (const host of ['maps.mail.ru/osm/tools/overpass', 'overpass.kumi.systems']) {
    try {
      const data = await json('https://' + host + '/api/interpreter?data=' + encodeURIComponent(query))
      if (!data.remark && data.elements.some((e) => e.tags?.highway))
        return project(data.elements, origin.lat, origin.lon)
    } catch {
      /* Try the second public mirror. */
    }
  }
  throw Error('No streets available')
}
const progress = (n, total) =>
  status(total ? 'Loading map · ' + n + ' / ' + total + ' tiles' : 'Trying OpenStreetMap…')
function install(map, p, state) {
  data = { ...map }
  place = p
  s = state
  extent = map === cache.get('home') ? [-1375, -460, 2185, 1540] : footprint()
  sync()
  draw()
  counts()
  status('')
  picking = false
}
async function load(
  p,
  state = {
    ...s,
    title: p.name,
    subtitle: p.country,
    cx: 405,
    cy: 540,
    pins: [],
    overlays: [],
    detail: s.detail,
    terrain: s.terrain,
    shape: s.shape,
  },
) {
  const start = performance.now()
  let phase = '1/4 · Locating ' + p.name
  const timer = setInterval(
    () => status(phase + ' · ' + Math.floor((performance.now() - start) / 1000) + 's'),
    500,
  )
  try {
    const map = await mapFor(p, state, (n, t) => {
      phase = '2/4 · ' + (t ? n + ' / ' + t + ' tiles' : 'OpenStreetMap')
    })
    phase = '3/4 · Preparing layers'
    install(map, p, state)
    if (s.detail || s.terrain || s.overlays.length || s.shape === 'City limits') await enrich()
    phase = '4/4 · Drawing poster'
    remember()
  } finally {
    clearInterval(timer)
  }
}
function candidates(q) {
  const v = q.toLowerCase()
  return cities.filter((c) => label(c).toLowerCase().includes(v)).slice(0, 16)
}
async function search(q) {
  const exact = cities.find((c) => label(c).toLowerCase() === q.toLowerCase())
  if (exact) return [exact]
  const options = candidates(q).filter((c) => c.name.toLowerCase() === q.toLowerCase())
  if (options.length) return options
  if (/^[-0-9.]+,\s*[-0-9.]+$/.test(q)) return [{ name: 'Location', country: '', ...parsePin(q) }]
  const [name, country] = q.split(',').map((v) => v.trim())
  try {
    const d = await json(
      'https://geocoding-api.open-meteo.com/v1/search?count=10&language=en&name=' +
        encodeURIComponent(name),
      9000,
    )
    const found = (d.results || [])
      .filter(
        (r) =>
          !country ||
          [r.country, r.admin1, r.country_code].some((v) => v?.toLowerCase() === country.toLowerCase()),
      )
      .map((r) => ({
        name: r.name,
        country: r.country || '',
        region: r.admin1,
        lat: r.latitude,
        lon: r.longitude,
      }))
      .filter(validPlace)
    if (found.length) return found
  } catch {}
  const result = await json(
    'https://photon.komoot.io/api/?limit=8&lang=en&q=' + encodeURIComponent(q),
    9000,
  )
  return result.features
    .map((f) => ({
      name: f.properties.name,
      country: f.properties.country || '',
      region: f.properties.state,
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
    }))
    .filter(validPlace)
}
const suggest = (e) => {
  $('suggestions').replaceChildren(
    ...candidates(e.target.value).map((p) => new Option(label(p), label(p))),
  )
}
$('city').oninput = suggest
$('search').onsubmit = (e) => {
  e.preventDefault()
  task(async () => {
    status('Finding city…')
    const results = await search($('city').value.trim())
    if (!results.length) throw Error('No match. Try a city and country.')
    if (results.length === 1) return load(results[0])
    status('')
    modal('Choose a location')
    for (const p of results)
      button($('body'), [p.name, p.region, p.country].filter(Boolean).join(', '), () => {
        close()
        task(() => load(p))
      })
  })
}
$('browse').onclick = () => {
  modal(
    'Browse cities',
    '<input id="filter" placeholder="City or country"><select id="order"><option>Region</option><option>A–Z</option><option>Z–A</option></select><div id="list"></div>',
  )
  function list() {
    const root = $('list'),
      byRegion = $('order').selectedIndex === 0
    root.replaceChildren()
    const groups = new Map()
    for (const p of cities
      .filter((p) => label(p).toLowerCase().includes($('filter').value.toLowerCase()))
      .sort(
        (a, b) =>
          (byRegion ? a.region.localeCompare(b.region) : 0) ||
          a.name.localeCompare(b.name) * ($('order').selectedIndex === 2 ? -1 : 1),
      )) {
      if (byRegion && !groups.has(p.region))
        groups.set(p.region, group(root, p.region, !!$('filter').value))
      button(groups.get(p.region) || root, label(p), () => {
        close()
        task(() => load(p))
      })
    }
  }
  $('filter').oninput = list
  $('order').onchange = list
  list()
}
function artStyle(t) {
  return {
    mosaic: ['Macao', 'Barcelona', 'Default', 'Heerhugowaard'].includes(t.name),
    fills: t.name === 'Macao' ? ['#ffc857', '#e9724c', '#c5283d'] : ['#433633', '#ff5e5b'],
    hatch: !t.name.includes('Plotter') && t.name !== 'Minimal',
    shape: t.name === 'Macao' ? 'Circle' : 'Rectangle',
    hidden:
      t.name === 'Minimal' ? ['water', 'ocean', 'river', 'forest', 'parks', 'beach'] : [],
    area:
      { Macao: 22, Minimal: 8, Default: 20, Barcelona: 12, 'Barcelona Plotter': 12, Heerhugowaard: 18 }[
        t.name
      ] || Math.min(s.area, 36),
  }
}
function thumbnail(theme, canvas, detail) {
  const ctx = canvas.getContext('2d'),
    c = colors(theme),
    art = detail && artStyle(theme),
    map = detail || data,
    paths = detail ? detailThumbs : thumbs,
    plot = theme.name.includes('Plotter'),
    dark = ['Default', 'Barcelona', 'Heerhugowaard'].includes(theme.name)
  canvas.width = 360
  canvas.height = 480
  ctx.scale(1.5, 1.5)
  ctx.fillStyle = c.bg
  ctx.fillRect(0, 0, 240, 320)
  ctx.save()
  if (art?.shape === 'Circle') {
    ctx.beginPath()
    ctx.arc(120, 133, 110, 0, 7)
    ctx.clip()
  }
  const zoom = art ? 64 / art.area : Math.max(0.44, 64 / s.area)
  ctx.translate(120, art ? 160 : 155)
  ctx.scale(zoom, zoom)
  // The bundled buildings cover the city centre only.
  ctx.translate(...(map.bundled ? [-405, -540] : [-s.cx, -s.cy]))
  ctx.lineCap = ctx.lineJoin = 'round'
  for (const k of layers) {
    if (
      !map[k] ||
      (detail === null && k === 'buildings') ||
      art?.hidden.includes(k) ||
      (theme.group === 'City Roads' &&
        !['motorway', 'primary', 'secondary', 'tertiary', 'residential'].includes(k))
    )
      continue
    const path = (paths[k] ??= new Path2D(map[k]))
    ctx.fillStyle = ctx.strokeStyle = c[colorKey(k)]
    if (['parks', 'water', 'buildings', 'ocean', 'parking', 'forest', 'beach'].includes(k)) {
      if (art && k === 'buildings' && art.mosaic) {
        const sets = art.fills.map(() => '')
        map[k]
          .split('M')
          .slice(1)
          .forEach((d, i) => (sets[i % sets.length] += 'M' + d))
        sets.forEach((d, i) => {
          ctx.fillStyle = i ? art.fills[i] : c.buildings
          ctx.fill(new Path2D(d))
        })
      } else if (!plot) ctx.fill(path)
      if (art) {
        ctx.strokeStyle = c.text
        ctx.lineWidth = 0.4 / zoom
        ctx.stroke(path)
      }
    } else {
      if (dark && k !== 'river' && k !== 'rail') ctx.strokeStyle = '#2f3737'
      ctx.lineWidth = art ? (widths[k] * 1.4) / zoom : ((k === 'residential' ? 1 : 2) * 0.44) / zoom
      ctx.stroke(path)
    }
  }
  ctx.restore()
  const fade = ctx.createLinearGradient(0, 202, 0, 294)
  fade.addColorStop(0, c.bg + '00')
  fade.addColorStop(art ? 0.55 : 1, c.bg)
  ctx.fillStyle = fade
  ctx.fillRect(0, 202, 240, 118)
  ctx.fillStyle = c.text
  ctx.textAlign = 'center'
  ctx.font = 'bold 20px sans-serif'
  ctx.fillText(s.title.toUpperCase(), 120, 283, 215)
  ctx.font = '12px sans-serif'
  ctx.fillText(s.subtitle, 120, 302, 215)
}
let detailThumbs = {}
let thumbs = {}
function chooseTheme(index) {
  close()
  const t = themes[index]
  s.theme = index
  s.custom = {}
  s.order = [...layers]
  s.opacity = {}
  s.sizes = {}
  s.hidden = []
  s.mosaic = false
  s.hatch = false
  s.fade = true
  s.shape = 'Rectangle'
  s.weight = 1
  if (t.group === 'PrettyMaps') {
    Object.assign(s, artStyle(t))
    s.detail = true
  } else {
    s.detail = false
    delete data.buildings
  }
  sync()
  draw()
  if (s.detail) task(() => refresh(true)).then(() => refocus('compare'))
}
function gallery() {
  modal(
    'Preset gallery',
    `<div class="tools">
      <div class="find">
        <svg aria-hidden="true" class="icon" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>
        <input type="search" id="themeFilter" aria-label="Search themes" placeholder="Search themes">
      </div>
      <select id="tone" aria-label="Background"><option value="">Light &amp; dark</option><option>Light</option><option>Dark</option></select>
      <span id="found" role="status"></span>
      <div class="chips" id="collections" role="group" aria-label="Collection"></div>
    </div>
    <div id="gallery">
      <div id="noThemes" hidden><p>No themes match these filters.</p></div>
      <small>Preview maps © OpenStreetMap contributors. City Maps and PrettyMaps styles are Cityprint adaptations.</small>
    </div>`,
  )
  $('modal').className = 'gallery'
  thumbs = {}
  detailThumbs = {}
  const root = $('gallery'),
    empty = $('noThemes'),
    groups = [...new Set(themes.map((t) => t.group))],
    tiles = []
  let chosen = ''
  let detail
  const paint = async (t, canvas) => {
    // Other presets turn buildings off, so leave them out of the preview.
    if (t.group !== 'PrettyMaps') return thumbnail(t, canvas, null)
    // Vadodara ships with buildings. Elsewhere, use whatever is already loaded.
    detail ??=
      label(place) === label(home)
        ? json('vadodara-detail.json').then((d) => ({ ...d, bundled: true })).catch(() => data)
        : Promise.resolve(data)
    thumbnail(t, canvas, await detail)
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries)
        if (isIntersecting) {
          observer.unobserve(target)
          paint(themes[target.dataset.theme], target)
        }
    },
    { root, rootMargin: '200px' },
  )
  $('modal').addEventListener('close', () => observer.disconnect(), { once: true })
  const sections = groups.map((name) => {
    const el = document.createElement('section'),
      title = document.createElement('h3'),
      cards = document.createElement('div')
    title.textContent = name
    cards.className = 'cards'
    el.append(title, cards)
    empty.before(el)
    themes.forEach((t, i) => {
      if (t.group !== name) return
      const b = button(cards, '', () => chooseTheme(i), 'tile'),
        canvas = document.createElement('canvas'),
        text = document.createElement('span')
      text.textContent = t.name
      b.append(canvas, text)
      b.setAttribute('aria-pressed', s.theme === i)
      canvas.dataset.theme = i
      observer.observe(canvas)
      const [red, green, blue] = t.bg.match(/\w\w/g).map((v) => parseInt(v, 16))
      tiles.push([
        b,
        name,
        [t.name, name, t.slug || ''].join(' ').toLowerCase(),
        red * 0.3 + green * 0.59 + blue * 0.11 > 128 ? 'Light' : 'Dark',
      ])
    })
    return el
  })
  function show() {
    const query = $('themeFilter').value.trim().toLowerCase()
    const tone = $('tone').value
    let count = 0
    for (const [b, name, words, shade] of tiles) {
      b.hidden = (chosen && chosen !== name) || (tone && tone !== shade) || !words.includes(query)
      if (!b.hidden) count++
    }
    for (const el of sections) el.hidden = !el.querySelector('.tile:not([hidden])')
    empty.hidden = count > 0
    $('found').textContent = count + (count === 1 ? ' theme' : ' themes')
    root.scrollTop = 0
  }
  for (const name of ['', ...groups]) {
    const count = name ? themes.filter((t) => t.group === name).length : themes.length
    const chip = button($('collections'), name || 'All', () => {
      chosen = name
      for (const el of $('collections').children) el.setAttribute('aria-pressed', el === chip)
      chip.scrollIntoView({ block: 'nearest', inline: 'nearest' })
      show()
    }, 'chip')
    chip.setAttribute('aria-pressed', !name)
    chip.onfocus = () => chip.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const n = document.createElement('span')
    n.textContent = count
    chip.append(' ', n)
  }
  button(empty, 'Show all themes', () => {
    $('themeFilter').value = $('tone').value = ''
    $('collections').firstChild.click()
    $('themeFilter').focus()
  })
  $('themeFilter').oninput = show
  $('tone').onchange = show
  root.onkeydown = (e) => {
    const list = tiles.map(([b]) => b).filter((b) => b.offsetParent),
      at = list.indexOf(document.activeElement)
    if (at < 0 || e.ctrlKey || e.metaKey || e.altKey) return
    const from = list[at].getBoundingClientRect()
    // Up and down keep to the same column, across collections.
    const column = (rows) =>
      rows.find((b) => Math.abs(b.getBoundingClientRect().left - from.left) < 2)
    const next = {
      ArrowRight: () => list[at + 1],
      ArrowLeft: () => list[at - 1],
      ArrowDown: () => column(list.slice(at + 1)),
      ArrowUp: () => column(list.slice(0, at).reverse()),
      Home: () => list[0],
      End: () => list.at(-1),
    }[e.key]
    if (!next) return
    e.preventDefault()
    next()?.focus()
  }
  show()
  const current = root.querySelector(".tile[aria-pressed='true']")
  if (current?.getBoundingClientRect().top > root.getBoundingClientRect().top + root.clientHeight / 2)
    current.scrollIntoView({ block: 'center' })
}
$('compare').onclick = gallery
function check(root, text, value, fn) {
  const el = document.createElement('label'),
    input = document.createElement('input')
  el.className = 'check'
  input.type = 'checkbox'
  input.checked = value
  input.onchange = () => fn(input.checked)
  el.append(input, text)
  root.append(el)
}
function colorInput(root, value, fn) {
  const input = document.createElement('input')
  input.type = 'color'
  input.value = value
  input.onchange = () => {
    fn(input.value)
    draw()
  }
  root.append(input)
}
$('layers').onclick = () => {
  modal(
    'Colors & layers',
    '<label>Line weight<input id="weight" type="range" min=".2" max="5" step=".1"></label>',
  )
  $('weight').value = s.weight
  $('weight').onchange = (e) => {
    s.weight = +e.target.value
    draw()
  }
  const t = colors({ ...themes[s.theme], ...s.custom })
  for (const k of ['bg', 'text', ...layers.slice().reverse()]) {
    const row = document.createElement('div')
    row.className = 'layer'
    $('body').append(row)
    const name = { bg: 'Background', text: 'Typography' }[k] || k[0].toUpperCase() + k.slice(1)
    if (layers.includes(k))
      check(row, name, !s.hidden.includes(k), (on) => {
        s.hidden = on ? s.hidden.filter((x) => x !== k) : [...s.hidden, k]
        draw()
      })
    else row.append(name)
    colorInput(row, t[colorKey(k)], (v) => (s.custom[colorKey(k)] = v))
  }
  const advanced = group($('body'), 'Layer order, widths & opacity')
  const refreshRows = () => {
    advanced.querySelectorAll('div').forEach((row) => row.remove())
    for (const [i, k] of s.order.entries()) {
      const row = document.createElement('div')
      row.className = 'layer'
      advanced.append(row)
      row.append(k)
      for (const mode of ['sizes', 'opacity']) {
        const slider = document.createElement('input')
        slider.type = 'range'
        slider.min = mode === 'sizes' ? 0.2 : 0
        slider.max = mode === 'sizes' ? 5 : 1
        slider.step = 0.05
        slider.title = k + ' ' + (mode === 'sizes' ? 'width' : 'opacity')
        slider.value = s[mode][k] ?? 1
        slider.onchange = () => {
          s[mode][k] = +slider.value
          draw()
        }
        if (
          mode === 'opacity' ||
          ['river', 'rail', 'motorway', 'primary', 'secondary', 'tertiary', 'residential'].includes(k)
        )
          row.append(slider)
      }
      const b = button(row, '↑', () => {
        s.order.splice(i - 1, 0, ...s.order.splice(i, 1))
        refreshRows()
        draw()
      })
      b.disabled = i === 0
      b.title = 'Move behind previous layer'
    }
  }
  refreshRows()
  const mosaic = group($('body'), 'Building palette')
  const chips = document.createElement('div')
  chips.className = 'row'
  mosaic.append(chips)
  function fillChips() {
    chips.replaceChildren()
    s.fills.forEach((color, i) =>
      colorInput(chips, i ? color : t.buildings, (v) => {
        s.fills[i] = v
        if (!i) s.custom.buildings = v
        s.mosaic = true
      }),
    )
  }
  fillChips()
  button(mosaic, 'Add color', () => {
    if (s.fills.length < 8) s.fills.push('#94bccc')
    fillChips()
    draw()
  })
  button(mosaic, 'Remove last color', () => {
    if (s.fills.length > 1) s.fills.pop()
    fillChips()
    draw()
  })
  for (const [id, text] of [
    ['fade', 'Fade behind labels'],
    ['mosaic', 'Multicolor buildings'],
    ['hatch', 'Stipple water'],
  ])
    check($('body'), text, s[id], (v) => {
      s[id] = v
      draw()
    })
  button($('body'), 'Save custom preset', () => {
    const name = prompt('Preset name')
    if (!name) return
    const preset = { ...t, ...s.custom, slug: undefined, name: name.slice(0, 38), group: 'My presets' }
    store('palettes', [...read('palettes'), preset])
    themes.push(preset)
    s.theme = themes.length - 1
    draw()
    close()
  })
  button($('body'), 'Reset layer styling', () => {
    s.custom = {}
    s.hidden = []
    s.weight = 1
    s.fade = true
    s.opacity = {}
    s.sizes = {}
    s.order = [...layers]
    s.hatch = false
    s.mosaic = false
    draw()
    close()
  })
}
const boundaries = new Map()
async function boundary(target = place) {
  const key = label(target) + s.ratio + s.format + s.flip
  if (boundaries.has(key)) return boundaries.get(key)
  const url =
    'https://nominatim.openstreetmap.org/search?format=jsonv2&polygon_geojson=1&polygon_threshold=0.0002&limit=6&q=' +
    encodeURIComponent(label(target))
  const results = await json(url)
  const region = results
    .filter((r) => ['Polygon', 'MultiPolygon'].includes(r.geojson?.type))
    .sort(
      (a, b) =>
        Math.hypot(a.lat - target.lat, a.lon - target.lon) -
        Math.hypot(b.lat - target.lat, b.lon - target.lon),
    )[0]
  if (!region) throw Error('No city polygon found. Select a rectangle or circle.')
  const polygons =
    region.geojson.type === 'Polygon' ? [region.geojson.coordinates] : region.geojson.coordinates
  const path = polygons
    .flat()
    .map(
      (ring) =>
        'M' +
        ring
          .map(([lon, lat]) =>
            point({ lat, lon }, target)
              .map((v) => v.toFixed(2))
              .join(','),
          )
          .join(' ') +
        'Z',
    )
    .join('')
  const [south, north, west, east] = region.boundingbox.map(Number)
  const [a, b] = point({ lat: north, lon: east }, target),
    [c, d] = point({ lat: south, lon: west }, target)
  const f = frame(s)
  const result = {
    region:
      region.display_name + (d - b > 3500 || ((a - c) * f.h) / f.w > 3500 ? ' · cropped to 70 km' : ''),
    path,
    cx: (a + c) / 2,
    cy: (b + d) / 2,
    area: Math.min(700, Math.max(8, Math.ceil(0.21 * Math.max(d - b, ((a - c) * f.h) / f.w)))),
  }
  boundaries.set(key, result)
  return result
}
async function overlays(state, missing) {
  const list = []
  for (const p of state.overlays) {
    let map
    try {
      map = await mapFor(p, state, progress)
    } catch (e) {
      if (!missing) throw e
      missing(p)
      continue
    }
    list.push(
      ['motorway', 'primary', 'secondary', 'tertiary', 'residential'].map((k) => map[k] || '').join(''),
    )
  }
  return list
}
async function enrich() {
  const f = frame(s),
    ratio = f.w / f.h
  status('Loading map detail…')
  let warning = ''
  data.overlays = await overlays(s, (p) => (warning = 'No streets found for ' + label(p) + ' here.'))
  if (s.shape === 'City limits' && !data.boundary) {
    const r = await boundary()
    data.boundary = r.path
    data.region = r.region
  }
  for (const [flag, mode] of [
    ['detail', 'buildings'],
    ['terrain', 'terrain'],
  ]) {
    if (!s[flag]) {
      delete data[mode]
      continue
    }
    if (mode === 'buildings' && data.buildings && data.bundled) continue
    if (mode === 'buildings' && s.area > 100) {
      s.detail = false
      delete data.buildings
      warning ||= 'Zoom to 10 km or closer to load individual buildings.'
      continue
    }
    const extra = await tiles(place, s.area / 10, ratio, mode, progress, [s.cx, s.cy])
    if (!extra[mode]) {
      warning ||= 'No ' + mode + ' available here. Try another location.'
      continue
    }
    Object.assign(data, extra)
    data.tiles = true
  }
  draw()
  counts()
  if (warning) throw Error(warning)
  status('')
}
let extent
function footprint() {
  const { width, scale } = frame(s)
  return [s.cx - width / 2 / scale, s.cy - 540 / scale, s.cx + width / 2 / scale, s.cy + 540 / scale]
}
async function refresh(force = false) {
  const bounds = footprint()
  if (
    force ||
    data.loadedHeight > s.area / 5 ||
    !extent ||
    bounds.some((v, i) => (i < 2 ? v < extent[i] : v > extent[i]))
  ) {
    const map = await mapFor(place, s, progress)
    const boundary = data.boundary,
      region = data.region
    install(map, place, s)
    data.boundary = boundary
    data.region = region
  }
  if (s.detail || s.terrain || s.overlays.length || s.shape === 'City limits') await enrich()
  draw()
  status('')
}
const icon = (path) => `<svg aria-hidden="true" class="icon" viewBox="0 0 24 24">${path}</svg>`
const cross = icon('<path d="M6 6l12 12M18 6 6 18"/>')
function iconButton(parent, text, fn) {
  const el = button(parent, '', fn, 'alt square')
  el.innerHTML = cross
  el.title = text
  el.setAttribute('aria-label', text)
  return el
}
function toolInfo() {
  $('pinsInfo').textContent = s.pins.length ? s.pins.length + ' of 5 pins' : 'Mark a place'
  // Name only what is on the poster, not a layer that failed to load.
  const drawn = data?.overlays?.length
  const on = [
    s.shape !== 'Rectangle' && s.shape,
    s.detail && data?.buildings && 'Buildings',
    s.terrain && data?.terrain && 'Hillshade',
    drawn && drawn + (drawn > 1 ? ' overlays' : ' overlay'),
  ].filter(Boolean)
  $('detailsInfo').textContent = on.length ? on.join(', ') : 'Frame and layers'
}
$('detailsBtn').onclick = () => {
  // Buildings load only at 10 km or closer, unless the bundled ones are in use.
  const tooWide = !s.detail && s.area > 100
  const row = (id, name, text, off) =>
    `<label class="switch"><span>${name}<small>${text}</small></span><input type="checkbox" role="switch" id="${id}"${off ? ' disabled' : ''}></label>`
  modal(
    'Map detail',
    `<h3 id="frameTitle">Frame</h3>
    <div class="choices" id="frames" role="group" aria-labelledby="frameTitle"></div>
    <p id="frameHint"></p>
    <div class="line"><span>Zoom and center to show the whole city</span></div>
    <h3>Layers</h3>
    ${row('layerDetail', 'Building footprints', tooWide ? 'Set map height to 10 km or less to use this. It is ' + (s.area / 10).toFixed(1) + ' km now.' : 'Looks best below 6 km.', tooWide)}
    ${row('layerTerrain', 'Hillshade', 'Shaded relief for hills and valleys.')}
    <h3>Overlay cities <small id="stackCount"></small></h3>
    <p>Draw other cities’ streets over this map at the same scale, in the landmark color.</p>
    <div id="stack"></div>
    <form class="line" id="stackForm">
      <input list="suggestions" id="overlayCity" aria-label="City to overlay" placeholder="City, country" required>
      <button class="alt">Add</button>
    </form>
    <div class="foot"></div>`,
  )
  $('modal').className = 'sheet'
  const settings = {
    detail: s.detail,
    terrain: s.terrain,
    overlays: [...s.overlays],
    shape: s.shape,
  }
  const shapes = {
    Rectangle: '<rect x="5" y="3" width="14" height="18" rx="1"/>',
    Circle: '<circle cx="12" cy="12" r="9"/>',
    'City limits': '<path d="m7 4 6 1 4-1 3 7-3 3 1 5-7 2-4-4-4-1 1-6z"/>',
  }
  for (const [name, path] of Object.entries(shapes)) {
    const b = button($('frames'), '', () => pick(name), 'alt choice')
    b.innerHTML = icon(path) + name
    b.dataset.shape = name
  }
  function pick(name) {
    settings.shape = name
    for (const b of $('frames').children) b.setAttribute('aria-pressed', b.dataset.shape === name)
    $('frameHint').textContent = {
      Rectangle: 'The map fills the poster.',
      Circle: 'The map sits in a circle above the title.',
      'City limits':
        'Cuts the map to the official city boundary and zooms to fit. Very large cities may not fit fully.',
    }[name]
  }
  pick(s.shape)
  function commit(fit) {
    if (busy) return
    // Add a city that was typed but not added yet, and let the user check it.
    if (!$('stackForm').hidden && $('overlayCity').value.trim()) return $('stackForm').requestSubmit()
    task(async () => {
      if (fit) status('Finding the city extent…')
      const r =
        fit &&
        (await Promise.race([
          boundary(),
          new Promise((done) => $('modal').addEventListener('close', done, { once: true })),
        ]))
      // Closing the dialog during the lookup cancels it.
      if (!$('modal').open || !foot.isConnected) return status('')
      Object.assign(s, settings)
      if (r) {
        s.area = r.area
        s.cx = r.cx
        s.cy = r.cy
        data.boundary = r.path
        data.region = r.region
      }
      close()
      sync()
      await refresh(true)
      if (r) status(r.region)
    }).then(() => refocus('detailsBtn'))
  }
  button(document.querySelector('.sheet .line'), 'Fit city', () => commit(true))
  function stackRows() {
    $('stack').replaceChildren()
    for (const p of settings.overlays) {
      const el = document.createElement('div')
      el.className = 'line item'
      el.append(label(p))
      iconButton(el, 'Remove ' + label(p), () => {
        settings.overlays.splice(settings.overlays.indexOf(p), 1)
        stackRows()
        $('overlayCity').focus()
      })
      $('stack').append(el)
    }
    $('stackCount').textContent = settings.overlays.length + ' of 3'
    $('stackForm').hidden = settings.overlays.length >= 3
  }
  stackRows()
  $('overlayCity').oninput = suggest
  $('stackForm').onsubmit = (e) => {
    e.preventDefault()
    task(async () => {
      status('Finding the city…')
      const [p] = await search($('overlayCity').value.trim())
      if (!p) throw Error('No city found. Try adding the country.')
      if (!foot.isConnected || !$('modal').open) return status('')
      if (settings.overlays.some((o) => label(o) === label(p))) throw Error('Already added.')
      settings.overlays.push(p)
      $('overlayCity').value = ''
      stackRows()
      status('')
      if ($('stackForm').hidden) $('stack').lastChild.querySelector('button').focus()
      else $('overlayCity').scrollIntoView({ block: 'nearest' })
    })
  }
  for (const [id, key] of [
    ['layerDetail', 'detail'],
    ['layerTerrain', 'terrain'],
  ]) {
    $(id).checked = s[key]
    $(id).onchange = () => (settings[key] = $(id).checked)
  }
  const foot = document.querySelector('.sheet .foot')
  button(foot, 'Cancel', close)
  // Refit only when the frame changes, so a manual zoom or position survives.
  const apply = () => commit(settings.shape === 'City limits' && s.shape !== 'City limits')
  button(foot, 'Apply', apply, '')
}
function parsePin(value) {
  let v = value
  try {
    v = decodeURIComponent(value)
  } catch {}
  const pair =
    v.match(/!3d(-?[\d.]+)!4d(-?[\d.]+)/) ||
    v.match(/(?:@|[?&](?:q|query|ll|destination)=|^)(-?[\d.]+)\s*,\s*(-?[\d.]+)/) ||
    v.match(/#map=[\d.]+\/(-?[\d.]+)\/(-?[\d.]+)/)
  const params = new URLSearchParams(v.split('?')[1])
  const lat = Number(params.get('mlat') ?? pair?.[1]),
    lon = Number(params.get('mlon') ?? pair?.[2])
  if (!Number.isFinite(lat + lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180)
    throw Error('Paste coordinates or an expanded Google Maps or OpenStreetMap URL.')
  return { lat, lon }
}
$('pinsBtn').onclick = () => {
  const full = s.pins.length >= 5
  modal(
    'Landmarks',
    `<h3>Your pins <small>${s.pins.length} of 5</small></h3>
    <div id="pinList"></div>
    <label class="switch"><span>Pin color<small>Also used for overlay cities.</small></span></label>
    ${
      full
        ? '<p>All five pins are in use. Remove one to add another.</p>'
        : `<h3>Add a pin</h3>
    <form id="pinForm">
      <label>Name<input id="pinName" placeholder="Home, first date, favorite café" maxlength="35"></label>
      <div class="pick"></div>
      <label for="pinURL">Or enter a location</label>
      <div class="line">
        <input id="pinURL" placeholder="22.3072, 73.1812 or map link" aria-describedby="pinHelp" required>
        <button class="alt">Add</button>
      </div>
      <small id="pinHelp">Paste coordinates, or a full Google Maps or OpenStreetMap link.</small>
    </form>`
    }`,
  )
  $('modal').className = 'sheet'
  const list = $('pinList')
  if (!s.pins.length) list.innerHTML = '<p>No pins yet. Mark a home, a venue or a favorite spot.</p>'
  s.pins.forEach((p, i) => {
    const el = document.createElement('div')
    el.className = 'line item'
    el.innerHTML = icon('<path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/>')
    el.firstChild.style.color = s.pinColor
    const input = document.createElement('input')
    input.maxLength = 35
    input.value = p.label
    input.placeholder = 'Unnamed pin'
    input.setAttribute('aria-label', 'Name of pin ' + (i + 1))
    input.onchange = () => {
      p.label = input.value
      draw()
    }
    el.append(input)
    iconButton(el, 'Remove ' + (p.label || 'pin ' + (i + 1)), () => {
      s.pins.splice(s.pins.indexOf(p), 1)
      draw()
      $('pinsBtn').onclick()
      ;($('pinList').querySelector('button') || $('pinName')).focus()
    })
    list.append(el)
  })
  colorInput(document.querySelector('.sheet .switch'), s.pinColor, (v) => {
    s.pinColor = v
    for (const el of list.querySelectorAll('.icon')) if (el.parentNode.matches('.item')) el.style.color = v
  })
  if (full) return
  const add = button(
    document.querySelector('.sheet .pick'),
    '',
    () => {
      const name = $('pinName').value.trim()
      close()
      picking = { label: name }
      status('Tap the poster to place your landmark.')
      paper.scrollIntoView({ block: 'center' })
    },
    '',
  )
  add.type = 'button'
  add.innerHTML =
    icon('<circle cx="12" cy="12" r="7"/><path d="M12 2v6m0 8v6M2 12h6m8 0h6"/>') + 'Choose on poster'
  $('pinURL').oninput = () => {
    $('pinURL').removeAttribute('aria-invalid')
    $('notice').textContent = ''
  }
  $('pinForm').onsubmit = (e) => {
    e.preventDefault()
    try {
      const p = parsePin($('pinURL').value.trim())
      const [x, y] = point(p, place),
        [l, t, r, b] = footprint()
      if (x < l || x > r || y < t || y > b)
        throw Error('That place is outside this map. Zoom out or change the location.')
      s.pins.push({ ...p, label: $('pinName').value.trim() })
      draw()
      $('pinsBtn').onclick()
      $('notice').textContent = 'Pin added.'
      ;($('pinName') || $('pinList').lastChild.querySelector('button')).focus()
    } catch (e) {
      $('notice').textContent = e.message
      $('pinURL').setAttribute('aria-invalid', true)
      $('pinURL').focus()
    }
  }
}
function snapshot() {
  const state = structuredClone(s)
  if (themes[s.theme].group === 'My presets') {
    state.theme = 0
    for (const k of ['bg', 'text', ...layers.map(colorKey)])
      state.custom[k] = colors({ ...themes[s.theme], ...s.custom })[k]
  }
  return { place, state }
}
function link() {
  return location.href.split('#')[0] + '#poster=' + encodeURIComponent(JSON.stringify(snapshot()))
}
$('share').onclick = async () => {
  try {
    await navigator.clipboard.writeText(link())
    status('Poster link copied.')
  } catch {
    prompt('Copy this poster link', link())
  }
}
$('email').onclick = () => {
  modal(
    'Send a poster',
    '<p>Share an image with an app on this device, or download a draft to open in your email client. You choose the recipient and send it.</p>',
  )
  button($('body'), 'Email a link', () => {
    location.href =
      'mailto:?subject=' +
      encodeURIComponent(place.name + ' map poster') +
      '&body=' +
      encodeURIComponent(link())
  })
  const prepare = button($('body'), 'Prepare PNG attachment', () =>
    task(async () => {
      status('Preparing attachment…')
      const file = new File(
        [await raster(paper.firstElementChild, undefined, undefined, s.dpi)],
        'cityprint.png',
        { type: 'image/png' },
      )
      prepare.remove()
      if (navigator.canShare?.({ files: [file] }))
        button($('body'), 'Share PNG', async () => {
          try {
            await navigator.share({ files: [file], title: place.name })
          } catch (e) {
            if (e.name !== 'AbortError') status('Cannot share this file. Try an email draft.')
          }
        })
      const { emailDraft } = await import('./share.js')
      button($('body'), 'Download email draft (.eml)', async () =>
        save(await emailDraft(file), 'cityprint.eml'),
      )
      status('Ready · ' + (file.size / 1048576).toFixed(1) + ' MB')
    }),
  )
}
function remember() {
  const item = snapshot()
  const canvas = document.createElement('canvas')
  thumbs = {}
  thumbnail({ ...themes[s.theme], ...s.custom }, canvas)
  item.image = canvas.toDataURL('image/jpeg', 0.7)
  item.time = Date.now()
  store(
    'posters',
    [
      item,
      ...read('posters').filter(
        (i) => JSON.stringify(i.state) !== JSON.stringify(item.state) || label(i.place) !== label(place),
      ),
    ].slice(0, 18),
  )
}
function restore(item) {
  if (!validPlace(item.place)) throw Error('Invalid location.')
  return load(item.place, validated(item.state))
}
$('library').onclick = $('historyBtn').onclick = () => {
  modal(
    'Your library',
    '<div class="row"><button id="keep">Save design</button><button id="styles" class="alt">Gallery</button></div><small>Saved on this device. Open a poster to restore its settings.</small><div id="recent" class="cards"></div>',
  )
  $('keep').onclick = () => {
    remember()
    $('library').click()
  }
  $('styles').onclick = gallery
  for (const item of read('posters')) {
    const box = document.createElement('div')
    $('recent').append(box)
    const b = button(
      box,
      item.state.title || item.place.name,
      () => {
        close()
        task(() => restore(item))
      },
      'tile',
    )
    const img = new Image()
    img.src = item.image
    b.prepend(img)
    button(box, 'Remove', () => {
      store(
        'posters',
        read('posters').filter((i) => i.time !== item.time),
      )
      $('library').click()
    })
  }
  button($('body'), 'Back up designs', () =>
    save(new Blob([JSON.stringify(read('posters'))], { type: 'application/json' }), 'cityprint.json'),
  )
  const file = document.createElement('input')
  file.type = 'file'
  file.accept = '.json'
  file.onchange = async () => {
    try {
      const items = JSON.parse(await file.files[0].text())
      if (!Array.isArray(items)) throw Error()
      store(
        'posters',
        items
          .filter((i) => validPlace(i?.place) && String(i.image).startsWith('data:image/jpeg;base64,'))
          .slice(0, 18)
          .map((i) => ({ ...i, state: validated(i.state) })),
      )
      $('library').click()
    } catch {
      $('notice').textContent = 'Could not import this backup.'
    }
  }
  button($('body'), 'Import backup', () => file.click())
  button($('body'), 'Clear local cache & history', async () => {
    if (confirm('Clear saved posters and cached maps?')) {
      cache.clear()
      store('posters', [])
      await caches.delete('cityprint-tiles-v1')
      $('library').click()
    }
  })
}
const safeName = (v) => v.replace(/[^\p{L}\p{N} ._-]/gu, '_').slice(0, 90)
async function output(type) {
  const svg = paper.firstElementChild
  let blob
  if (type === 'svg') blob = vector(svg)
  else {
    try {
      blob = await raster(svg, undefined, undefined, s.dpi)
    } catch {
      const { w, h } = frame(s)
      blob = await raster(svg, Math.round(w / 2), Math.round(h / 2))
      status('Device limit reached. Saved at half size.')
    }
  }
  save(blob, safeName(place.name + '-' + themes[s.theme].name) + '.' + type)
  remember()
}
for (const id of ['png', 'svg']) $(id).onclick = () => task(() => output(id))
$('batchBtn').onclick = () => {
  modal(
    'Batch export',
    '<p>Enter one city per line. The current style and format apply to each poster. Location-specific pins are omitted.</p><textarea rows="5" id="batch"></textarea><select id="filetype"><option>SVG</option><option>PNG</option></select>',
  )
  $('batch').value = label(place)
  button($('body'), 'Download ZIP', () =>
    task(async () => {
      const lines = $('batch')
        .value.split('\n')
        .map((v) => v.trim())
        .filter(Boolean)
      const ext = $('filetype').value.toLowerCase(),
        files = [],
        errors = []
      if (!lines.length) throw Error('Enter a city first.')
      for (const [i, q] of lines.entries()) {
        status(i + 1 + ' / ' + lines.length + ' · ' + q)
        try {
          const p = (await search(q))[0]
          if (!p) throw Error('Not found')
          const state = { ...s, cx: 405, cy: 540, pins: [], title: p.name, subtitle: p.country }
          const map = { ...(await mapFor(p, state, () => {})) }
          if (state.shape === 'City limits') {
            const r = await boundary(p)
            map.boundary = r.path
          }
          map.overlays = await overlays(state)
          const f = frame(state)
          for (const [k, m] of [
            ['detail', 'buildings'],
            ['terrain', 'terrain'],
          ])
            if (state[k] && !map[m])
              Object.assign(map, await tiles(p, state.area / 10, f.w / f.h, m, () => {}))
          const svg = render(map, p, state, themes[s.theme])
          files.push([
            i + 1 + '-' + safeName(p.name) + '.' + ext,
            ext === 'svg' ? vector(svg) : await raster(svg, undefined, undefined, state.dpi),
          ])
        } catch (e) {
          errors.push(q + ' · ' + e.message)
        }
      }
      if (files.length) save(await archive(files), 'cityprint.zip')
      status(files.length + ' exported. ' + errors.join(' / '))
    }),
  )
}
function updateTrack(slider) {
  slider.style.setProperty(
    '--level',
    ((slider.value - slider.min) / (slider.max - slider.min)) * 100 + '%',
  )
}
function showDistance() {
  const slider = $('area')
  const distance = (s.area / 10).toFixed(1) + ' km'
  $('distance').textContent = distance
  slider.setAttribute('aria-valuetext', distance)
  updateTrack(slider)
}
// A whole region holds hundreds of thousands of streets, too many to repaint
// on every frame. They step aside while the map moves; draw() brings them back.
const heavy = () => data?.residential?.length > 3e6
function quick() {
  const { scale } = frame(s)
  showDistance()
  if (heavy())
    for (const el of paper.querySelectorAll('#residential, [data-edge="residential"]'))
      el.setAttribute('display', 'none')
  $('roads')?.setAttribute(
    'transform',
    'translate(405 540) scale(' + scale + ') translate(' + -s.cx + ' ' + -s.cy + ')',
  )
}
let drag, pinch, typing
const touches = new Map()
const span = () => {
  const [a, b] = touches.values()
  return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
}
paper.onpointerdown = (e) => {
  if (!data || busy) return
  const rect = paper.getBoundingClientRect(),
    u = (s.area * 5) / rect.height
  if (picking) {
    s.pins.push({
      ...picking,
      ...position(
        [
          s.cx + (e.clientX - rect.left - rect.width / 2) * u,
          s.cy + (e.clientY - rect.top - rect.height / 2) * u,
        ],
        place,
      ),
    })
    picking = false
    status('')
    draw()
    return
  }
  paper.setPointerCapture(e.pointerId)
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (touches.size === 2) {
    pinch = { area: s.area, distance: span() }
    return
  }
  drag = {
    text: !!e.target.closest('#caption'),
    tx: s.tx,
    ty: s.ty,
    x: e.clientX,
    y: e.clientY,
    u,
    cx: s.cx,
    cy: s.cy,
  }
}
paper.onpointermove = (e) => {
  if (!drag) return
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pinch) {
    if (touches.size === 2) {
      s.area = Math.max(8, Math.min(700, Math.round((pinch.area * pinch.distance) / span())))
      $('area').value = s.area
      quick()
    }
    return
  }
  if (drag.text) {
    const f = frame(s)
    s.tx = Math.round(
      Math.max(
        -f.width * 0.42,
        Math.min(f.width * 0.42, drag.tx + (e.clientX - drag.x) * drag.u * f.scale),
      ),
    )
    s.ty = Math.round(Math.max(-860, Math.min(50, drag.ty + (e.clientY - drag.y) * drag.u * f.scale)))
    $('caption').setAttribute('transform', 'translate(' + s.tx + ' ' + s.ty + ')')
    return
  }
  s.cx = drag.cx - (e.clientX - drag.x) * drag.u
  s.cy = drag.cy - (e.clientY - drag.y) * drag.u
  if (Math.hypot(s.cx - 405, s.cy - 540) < 6 * drag.u) {
    s.cx = 405
    s.cy = 540
  }
  quick()
}
paper.onpointerup = paper.onpointercancel = (e) => {
  touches.delete(e.pointerId)
  if (!drag || touches.size) return
  pinch = null
  drag = null
  draw()
  task(() => refresh())
}
$('center').onclick = () => {
  s.tx = s.ty = 0
  s.cx = 405
  s.cy = 540
  s.area = 216
  sync()
  draw()
  task(() => refresh())
}
$('grid').onclick = () => $('grid').setAttribute('aria-pressed', paper.classList.toggle('guides'))
for (const k of fields) {
  const el = $(k)
  const update = () => {
    s[k] =
      el.type === 'checkbox' ? el.checked : el.type === 'range' || k === 'dpi' ? +el.value : el.value
    if (k === 'ratio' || k === 'format') {
      if (k === 'ratio') s.format = ''
      s.bleed = false
      s.flip = false
      s.dpi = ['2160,3840', '3840,2160'].includes(s.format) ? 200 : 300
      sync()
    }
  }
  if (k === 'ts' || k === 'ss') el.oninput = () => updateTrack(el)
  if (k === 'area')
    el.oninput = () => {
      update()
      quick()
    }
  if (k === 'title' || k === 'subtitle')
    el.oninput = () => {
      update()
      clearTimeout(typing)
      if (heavy()) typing = setTimeout(draw, 300)
      else draw()
    }
  el.onchange = () => {
    update()
    draw()
    if (['area', 'format', 'ratio', 'bleed'].includes(k)) task(() => refresh())
  }
}
$('flip').onclick = () => {
  s.flip = !s.flip
  draw()
  task(() => refresh())
}
function panel(tab) {
  for (const b of document.querySelectorAll('nav button')) {
    b.setAttribute('aria-pressed', b === tab)
    $(b.getAttribute('aria-controls')).classList.toggle('active', b === tab)
  }
}
for (const b of document.querySelectorAll('nav button')) b.onclick = () => panel(b)
function setDark(on) {
  document.body.classList.toggle('dark', on)
  $('dark').setAttribute('aria-pressed', on)
}
setDark(!!read('dark', false))
$('dark').onclick = () => {
  const on = !document.body.classList.contains('dark')
  setDark(on)
  store('dark', on)
}
$('reset').onclick = () =>
  task(async () => {
    panel(document.querySelector('nav button'))
    paper.classList.remove('guides')
    $('grid').setAttribute('aria-pressed', false)
    await load(home, fresh())
  })
async function start() {
  const [styles, records] = await Promise.all([json('themes.json'), json('cities.json')])
  themes = styles.concat(read('palettes'))
  cities = records.map(([name, country, lat, lon, region]) => ({ name, country, lat, lon, region }))
  for (const i of [0, 2, 7, 1, 16, themes.findIndex((t) => t.slug === 'default')]) {
    const t = themes[i],
      b = button($('swatches'), '', () => chooseTheme(i), '')
    b.title = t.slug === 'default' ? 'PrettyMaps Default' : t.name
    b.dataset.id = i
    b.setAttribute('aria-label', b.title)
    b.style.background =
      'linear-gradient(135deg,' +
      t.bg +
      ' 48%,' +
      t.road_primary +
      ' 48% 74%,' +
      t.road_residential +
      ' 74%)'
  }
  if (location.search.includes('theme=prettymaps-default') && !location.hash) {
    const state = {
      ...fresh(),
      theme: themes.findIndex((t) => t.slug === 'default'),
      mosaic: true,
      hatch: true,
      detail: true,
      fills: ['#433633', '#ff5e5b'],
      ratio: '1:1',
      title: '',
      subtitle: '',
      coords: false,
      area: 21,
      cx: 449,
      cy: 561,
    }
    await load(home, state)
    panel(document.querySelector('[aria-controls=stylePanel]'))
    return
  }
  if (location.hash.startsWith('#poster=')) {
    try {
      await restore(JSON.parse(decodeURIComponent(location.hash.slice(8))))
      return
    } catch (e) {
      console.warn(e)
    }
  }
  await load(home, fresh())
}
window.cityprint = {
  getSettings: snapshot,
  getLayers: () => structuredClone(data),
  getSVG: () => vector(paper.firstElementChild),
  open: async (location, options = {}) => {
    if (busy) throw Error('Please wait for the current operation')
    const p = typeof location === 'string' ? (await search(location))[0] : location
    if (!validPlace(p)) throw Error('Unknown location')
    await task(() =>
      restore({ place: p, state: { ...s, title: p.name, subtitle: p.country, ...options } }),
    )
  },
}
task(start)
