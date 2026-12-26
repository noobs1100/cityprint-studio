import {project} from './geometry.mjs'
const $ = id => document.getElementById(id)
const widths = {river:1.4,residential:.48,tertiary:.9,secondary:1.15,primary:1.45,motorway:1.7}
const home = {name:'Vadodara',country:'India',lat:22.304,lon:73.185}
let place, theme, themes, busy = false
const status = text => $('status').textContent = text

async function json(url, timeout=60000) {
  const r = await fetch(url,{signal:AbortSignal.timeout(timeout)})
  if (!r.ok) throw Error('Request failed')
  return r.json()
}

function drawMap(data) {
  const paths = Object.entries(data).map(([key,d]) =>
    '<path id="'+key+'" d="'+d+'" fill-rule="evenodd" stroke-width="'+(widths[key]||0)+'"/>'
  ).join('')
  $('paper').innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="3600" height="4800" viewBox="0 0 810 1080" role="img" aria-label="Map poster">
    <rect width="100%" height="100%" id="background"/>
    <g id="roads" stroke-linejoin="round" stroke-linecap="round">${paths}</g>
    <linearGradient id="fade" x2="0" y2="100%">
      <stop/><stop offset=".22" stop-opacity="0"/><stop offset=".68" stop-opacity="0"/>
      <stop offset=".88" stop-opacity=".94"/><stop offset="1"/>
    </linearGradient>
    <rect width="100%" height="100%" fill="url(#fade)"/>
    <g id="labels" text-anchor="middle" font-family="Arial,sans-serif">
      <text id="heading" x="405" y="920" font-weight="bold"/>
      <path d="M325 944h160" stroke="currentColor"/>
      <text id="country" x="405" y="976" letter-spacing="3"/>
      <text id="location" x="405" y="1009" font-size="14"/>
      <text id="credit" x="796" y="1067" font-size="10" text-anchor="end">© OpenStreetMap contributors</text>
    </g></svg>`
  styleMap(theme)
  resizePoster()
}

function styleMap(t) {
  theme = t
  $('palette').value = t.name
  for (const b of $('swatches').children) b.setAttribute('aria-pressed', b.title === t.name)
  $('background').setAttribute('fill',t.bg)
  for (const stop of $('fade').children) stop.setAttribute('stop-color',t.bg)
  $('labels').style.color = $('labels').style.fill = t.text
  for (const path of $('roads').children) {
    const key = path.id
    path.style.fill = widths[key] ? 'none' : t[key]
    path.style.stroke = key === 'river' ? t.water : t['road_'+key] || 'none'
  }
}

function resizePoster() {
  const [w,h] = $('ratio').value.split(':').map(Number)
  const ratio = w/h
  const width = 1080*ratio
  const unit = 4800/Math.max(w,h)
  $('paper').style.setProperty('--ratio',ratio)
  $('dimensions').textContent = w*unit+' × '+h*unit+' px'
  // Keep the same relative zoom inside the available 21.6 × 28.8 km map.
  const area = $('area')
  const fraction = (area.value-area.min)/(area.max-area.min)
  area.max = Math.min(288,Math.floor(216/ratio))
  area.value = Number(area.min)+fraction*(area.max-area.min)
  const svg = $('paper').firstElementChild
  if (!svg) return
  svg.setAttribute('width',w*unit)
  svg.setAttribute('height',h*unit)
  svg.setAttribute('viewBox',[(810-width)/2,0,width,1080].join(' '))
  for (const rect of svg.querySelectorAll('rect')) rect.setAttribute('x',(810-width)/2)
  $('credit').setAttribute('x',391+width/2)
  zoom()
  labels()
}

function zoom() {
  const height = $('area').value / 10
  $('distance').value = height.toFixed(1)+' km'
  $('roads')?.setAttribute('transform','translate(405 540) scale('+21.6/height+') translate(-405 -540)')
}

function labels() {
  if (!place) return
  const {lat,lon} = place
  for (const [id,input,size,space] of [['heading','title',55,13],['country','subtitle',20,3]]) {
    const el = $(id)
    el.textContent = $(input).value.toUpperCase()
    el.style.fontSize = size+'px'
    el.style.letterSpacing = space+'px'
    const scale = Math.min(1,Math.min(900,$('paper').firstElementChild.viewBox.baseVal.width*.89)/(el.getComputedTextLength() || 1))
    el.style.fontSize = size*scale+'px'
    el.style.letterSpacing = space*scale+'px'
  }
  $('location').textContent = $('coords').checked ?
    Math.abs(lat).toFixed(4)+'° '+(lat<0?'S':'N')+' / '+Math.abs(lon).toFixed(4)+'° '+(lon<0?'W':'E') : ''
}

async function findCity(query) {
  let result
  try {
    result = await json('https://photon.komoot.io/api/?limit=5&lang=en&q='+encodeURIComponent(query),8000)
  } catch {
    const [city,country] = query.split(',').map(s=>s.trim())
    const data = await json('https://geocoding-api.open-meteo.com/v1/search?name='+encodeURIComponent(city)+'&count=10&language=en',12000)
    const match = data.results?.find(r=>!country || [r.country,r.country_code,r.admin1].some(v=>v?.toLowerCase()===country.toLowerCase()))
    if (!match) return null
    return {name:match.name,country:match.country||'',lat:match.latitude,lon:match.longitude}
  }
  const item = result.features.find(f=>f.properties.osm_value==='city') || result.features[0]
  if (!item) return null
  const [lon,lat] = item.geometry.coordinates
  const {name,country} = item.properties
  return {lat,lon,name:name||query,country:country||''}
}

async function streets({lat,lon}) {
  const x = .099/Math.cos(lat*Math.PI/180)
  const bounds = [lat-.132,lon-x,lat+.132,lon+x].map(v=>v.toFixed(5))
  const query = '[out:json][timeout:45][bbox:'+bounds+'];(way[highway];way[natural=water];way[waterway~"^(river|riverbank)$"];way[leisure=park];way[landuse=grass];);out geom;'
  for (const host of ['maps.mail.ru/osm/tools/overpass','overpass.kumi.systems']) {
    try {
      const data = await json('https://'+host+'/api/interpreter?data='+encodeURIComponent(query))
      if (!data.remark && data.elements.some(e=>e.tags?.highway)) return project(data.elements,lat,lon)
    } catch { /* Try the second public mirror. */ }
  }
  throw Error('No streets available')
}

function lock(value) {
  busy = value
  for (const id of ['png','svg','reset','city']) $(id).disabled = busy || !place
  $('search').querySelector('button').disabled = busy
}

async function load(query) {
  if (busy) return
  lock(true)
  try {
    status('Finding city…')
    const next = /^vadodara(,? india)?$/i.test(query) ? home : await findCity(query)
    if (!next) return status('City not found. Try adding the country.')
    status('Drawing streets… This may take a minute.')
    const data = next===home ? await json('vadodara.json') : await streets(next)
    place = next
    $('city').value = [place.name,place.country].filter(Boolean).join(', ')
    $('title').value = place.name
    $('subtitle').value = place.country
    drawMap(data)
    status('')
  } catch {
    status('Could not load this map. Try another city or retry later.')
  } finally { lock(false) }
}

async function download(format) {
  lock(true)
  status('Preparing '+format.toUpperCase()+'…')
  let url, message = ''
  try {
    const source = new XMLSerializer().serializeToString($('paper').firstElementChild)
    url = URL.createObjectURL(new Blob([source],{type:'image/svg+xml'}))
    if (format==='png') {
      const img = new Image()
      img.src = url
      await img.decode()
      // Some mobile browsers cannot allocate a full print-size canvas.
      let png
      for (const scale of [1, .5]) {
        const canvas = document.createElement('canvas')
        canvas.width = img.naturalWidth*scale
        canvas.height = img.naturalHeight*scale
        try {
          const ctx = canvas.getContext('2d')
          if (!ctx) continue
          ctx.drawImage(img,0,0,canvas.width,canvas.height)
          if (!ctx.getImageData(0,0,1,1).data[3]) continue
          png = await new Promise(resolve=>canvas.toBlob(resolve))
          if (png) {
            if (scale < 1) message = 'Saved at '+canvas.width+' × '+canvas.height+' px due to device limits.'
            break
          }
        } catch (error) {
          if (scale < 1) throw error
        } finally {
          canvas.width = canvas.height = 0
        }
      }
      if (!png) throw Error('PNG encoding failed')
      URL.revokeObjectURL(url)
      url = URL.createObjectURL(png)
    }
    const a = document.createElement('a')
    a.href = url
    a.download = place.name+'-'+theme.name+'.'+format
    a.click()
    status(message)
  } catch { status('Export failed. Try SVG or another browser.') }
  finally {
    setTimeout(()=>URL.revokeObjectURL(url),30000)
    lock(false)
  }
}

const tabs = document.querySelectorAll('nav button')
function showPanel(tab) {
  for (const b of tabs) {
    b.setAttribute('aria-pressed',b === tab)
    $(b.getAttribute('aria-controls')).classList.toggle('active',b === tab)
  }
}
for (const tab of tabs) tab.onclick = ()=>showPanel(tab)
$('ratio').onchange = resizePoster
$('search').onsubmit = e => { e.preventDefault(); load($('city').value.trim()) }
$('area').oninput = zoom
for (const id of ['title','subtitle','coords']) $(id).oninput = labels
for (const id of ['png','svg']) $(id).onclick = ()=>download(id)
$('reset').onclick = ()=>{
  theme = themes[0]
  showPanel(tabs[0])
  $('ratio').value = '3:4'
  $('area').max = 288
  $('area').value = 216
  $('coords').checked = true
  load('Vadodara')
}
try {
  themes = await json('themes.json')
  theme = themes[0]
  for (const t of themes) {
    const b = document.createElement('button')
    b.title = t.name
    b.setAttribute('aria-label',t.name)
    b.style.background = 'linear-gradient(135deg,'+t.bg+' 48%,'+t.road_primary+' 48% 74%,'+t.road_residential+' 74%)'
    b.onclick = ()=>styleMap(t)
    $('swatches').append(b)
  }
  await load('Vadodara')
} catch { status('Please reload to try again.') }
