import { render, frame, printSize, colors, colorKey, layers, position, point } from './poster.js'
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
  $('modalTitle').textContent = title
  $('body').innerHTML = html
  $('notice').textContent = ''
  if (!$('modal').open) $('modal').showModal()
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
  }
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
  if (cache.size >= 5) cache.delete(cache.keys().next().value)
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
$('city').oninput = () => {
  $('suggestions').replaceChildren(
    ...candidates($('city').value).map((p) => new Option(label(p), label(p))),
  )
}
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
function thumbnail(theme, canvas) {
  const ctx = canvas.getContext('2d'),
    c = colors(theme)
  canvas.width = 240
  canvas.height = 320
  ctx.fillStyle = c.bg
  ctx.fillRect(0, 0, 240, 320)
  ctx.save()
  ctx.translate(120, 155)
  ctx.scale(0.44, 0.44)
  ctx.translate(-s.cx, -s.cy)
  for (const k of layers) {
    if (
      !data[k] ||
      (theme.group === 'City Roads' &&
        !['motorway', 'primary', 'secondary', 'tertiary', 'residential'].includes(k))
    )
      continue
    const path = (thumbs[k] ??= new Path2D(data[k]))
    ctx.fillStyle = ctx.strokeStyle = c[colorKey(k)]
    if (['parks', 'water', 'buildings', 'ocean', 'parking', 'forest', 'beach'].includes(k))
      ctx.fill(path)
    else {
      ctx.lineWidth = k === 'residential' ? 1 : 2
      ctx.stroke(path)
    }
  }
  ctx.restore()
  const fade = ctx.createLinearGradient(0, 202, 0, 294)
  fade.addColorStop(0, c.bg + '00')
  fade.addColorStop(1, c.bg)
  ctx.fillStyle = fade
  ctx.fillRect(0, 202, 240, 118)
  ctx.fillStyle = c.text
  ctx.textAlign = 'center'
  ctx.font = 'bold 17px sans-serif'
  ctx.fillText(s.title.toUpperCase(), 120, 283, 215)
  ctx.font = '11px sans-serif'
  ctx.fillText(s.subtitle, 120, 302, 215)
}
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
  s.shape = 'Rectangle'
  s.weight = 1
  if (t.group === 'PrettyMaps') {
    s.mosaic = ['Macao', 'Barcelona', 'Default', 'Heerhugowaard'].includes(t.name)
    s.fills = t.name === 'Macao' ? ['#ffc857', '#e9724c', '#c5283d'] : ['#433633', '#ff5e5b']
    s.hatch = !t.name.includes('Plotter') && t.name !== 'Minimal'
    if (t.name === 'Macao') s.shape = 'Circle'
    if (t.name === 'Minimal') s.hidden = ['water', 'ocean', 'river', 'forest', 'parks', 'beach']
    s.area =
      { Macao: 22, Minimal: 8, Default: 20, Barcelona: 12, 'Barcelona Plotter': 12, Heerhugowaard: 18 }[
        t.name
      ] || Math.min(s.area, 36)
    s.detail = true
    s.fade = false
  } else {
    s.detail = false
    s.fade = true
    delete data.buildings
  }
  sync()
  draw()
  if (s.detail) task(() => refresh(true))
}
function gallery() {
  modal(
    'Preset gallery · ' + themes.length,
    '<input type="search" id="themeFilter" placeholder="Find a theme or collection"><select id="collection"><option>All collections</option></select><div id="gallery"></div><small>Preview maps © OpenStreetMap contributors. City Maps and PrettyMaps styles are Cityprint adaptations.</small>',
  )
  const groups = [...new Set(themes.map((t) => t.group))]
  for (const g of groups) $('collection').add(new Option(g))
  thumbs = {}
  function show() {
    const root = $('gallery')
    root.replaceChildren()
    for (const name of groups) {
      if ($('collection').selectedIndex && $('collection').value !== name) continue
      const title = document.createElement('h3')
      title.textContent = name
      root.append(title)
      const div = document.createElement('div')
      div.className = 'cards'
      root.append(div)
      themes.forEach((t, i) => {
        if (
          t.group !== name ||
          ![t.name, t.group, t.slug || '']
            .join(' ')
            .toLowerCase()
            .includes($('themeFilter').value.toLowerCase())
        )
          return
        const b = button(div, t.name, () => chooseTheme(i), 'tile')
        b.setAttribute('aria-pressed', s.theme === i)
        const canvas = document.createElement('canvas')
        b.prepend(canvas)
        const observer = new IntersectionObserver((entries) => {
          if (entries[0].isIntersecting) {
            observer.disconnect()
            thumbnail(t, canvas)
          }
        })
        observer.observe(canvas)
      })
      if (!div.childElementCount) {
        title.remove()
        div.remove()
      }
    }
  }
  $('themeFilter').oninput = show
  $('collection').onchange = show
  show()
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
async function overlays(state) {
  const list = []
  for (const p of state.overlays) {
    const map = await mapFor(p, state, progress)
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
  data.overlays = await overlays(s)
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
      draw()
      throw Error('Zoom to 10 km or closer to load individual buildings.')
    }
    const extra = await tiles(place, s.area / 10, ratio, mode, progress, [s.cx, s.cy])
    if (!extra[mode]) throw Error('No ' + mode + ' available here. Try another location.')
    Object.assign(data, extra)
    data.tiles = true
  }
  draw()
  counts()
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
$('detailsBtn').onclick = () => {
  modal(
    'Map detail',
    '<label>Frame<select id="shape"><option>Rectangle</option><option>Circle</option><option>City limits</option></select></label><p>City limits uses an OpenStreetMap administrative boundary. Larger regions may extend beyond the 70 km frame.</p>',
  )
  $('shape').value = s.shape
  button($('body'), 'Fit city to frame', () =>
    task(async () => {
      status('Finding the city extent…')
      const r = await boundary()
      s.area = r.area
      s.cx = r.cx
      s.cy = r.cy
      data.boundary = r.path
      data.region = r.region
      close()
      sync()
      await refresh(true)
      status(r.region)
    }),
  )
  const settings = { detail: s.detail, terrain: s.terrain, overlays: [...s.overlays] }
  const stack = group($('body'), 'Overlay city street networks')
  stack.insertAdjacentHTML(
    'beforeend',
    '<p>Blend up to three more city centers at the same scale. The accent color comes from Landmarks.</p><input list="suggestions" id="overlayCity" placeholder="City, country">',
  )
  const stackList = document.createElement('div')
  stack.append(stackList)
  function stackRows() {
    stackList.replaceChildren()
    for (const p of settings.overlays)
      button(stackList, 'Remove ' + label(p), () => {
        settings.overlays.splice(settings.overlays.indexOf(p), 1)
        stackRows()
      })
  }
  stackRows()
  button(stack, 'Add city', () =>
    task(async () => {
      if (settings.overlays.length >= 3) throw Error('Three overlays already selected.')
      const [p] = await search($('overlayCity').value.trim())
      if (!p) throw Error('No city found')
      settings.overlays.push(p)
      stackRows()
      $('overlayCity').value = ''
    }),
  )

  for (const [id, name] of [
    ['detail', 'Building footprints · best below 6 km'],
    ['terrain', 'Hillshade · embeds relief in SVG'],
  ])
    check($('body'), name, s[id], (v) => (settings[id] = v))
  button($('body'), 'Apply layers', () => {
    const shape = $('shape').value
    close()
    task(async () => {
      Object.assign(s, settings)
      s.shape = shape
      if (shape === 'City limits') {
        const r = await boundary()
        data.boundary = r.path
        data.region = r.region
        s.area = r.area
        s.cx = r.cx
        s.cy = r.cy
      }
      sync()
      await refresh(true)
    })
  })
}
function parsePin(value) {
  let v = decodeURIComponent(value)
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
  modal(
    'Landmarks · ' + s.pins.length + ' / 5',
    '<p>Add up to five pins. Use a full map URL containing coordinates, or pick a point on the poster.</p>',
  )
  for (const p of s.pins) {
    const row = document.createElement('div')
    row.className = 'row'
    $('body').append(row)
    const input = document.createElement('input')
    input.maxLength = 35
    input.value = p.label
    input.onchange = () => {
      p.label = input.value
      draw()
    }
    row.append(input)
    button(row, 'Remove', () => {
      s.pins.splice(s.pins.indexOf(p), 1)
      draw()
      $('pinsBtn').click()
    })
  }
  colorInput($('body'), s.pinColor, (v) => (s.pinColor = v))
  if (s.pins.length >= 5) return
  $('body').insertAdjacentHTML(
    'beforeend',
    '<input id="pinName" placeholder="Landmark name" maxlength="35"><input id="pinURL" placeholder="Latitude, longitude or map link">',
  )
  button($('body'), 'Add landmark', () => {
    try {
      const p = parsePin($('pinURL').value.trim())
      const [x, y] = point(p, place),
        [l, t, r, b] = footprint()
      if (x < l || x > r || y < t || y > b)
        throw Error('Outside this map. Zoom out or change the location.')
      s.pins.push({ ...p, label: $('pinName').value })
      draw()
      close()
    } catch (e) {
      $('notice').textContent = e.message
    }
  })
  button($('body'), 'Pick on poster', () => {
    picking = { label: $('pinName').value }
    close()
    status('Tap the poster to place your landmark.')
    paper.scrollIntoView({ block: 'center' })
  })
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
function quick() {
  const { scale } = frame(s)
  showDistance()
  $('roads')?.setAttribute(
    'transform',
    'translate(405 540) scale(' + scale + ') translate(' + -s.cx + ' ' + -s.cy + ')',
  )
}
let drag, pinch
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
      draw()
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
      fade: false,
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
