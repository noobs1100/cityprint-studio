import { VectorTile, Pbf } from './vendor.js'
import { trace } from './geometry.mjs'

const rad = Math.PI / 180
let template
async function cached(url) {
  const cache = await window.caches?.open('cityprint-tiles-v1').catch(() => null)
  const hit = await cache?.match(url)
  if (hit) return hit
  let response
  // A wide map needs hundreds of tiles, so one dropped request must not lose it.
  for (let tries = 0; !response?.ok; tries++) {
    if (tries === 5) throw Error('Tile unavailable')
    response = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(() => null)
    if (!response?.ok) await new Promise((r) => setTimeout(r, 400 * 2 ** tries))
  }
  cache?.put(url, response.clone()).catch(() => {})
  return response
}
async function prune() {
  const cache = await window.caches?.open('cityprint-tiles-v1')
  const keys = (await cache?.keys()) || []
  await Promise.all(keys.slice(0, Math.max(0, keys.length - 1500)).map((k) => cache.delete(k)))
}
function tileLayer(name, c) {
  if (name === 'building') return 'buildings'
  if (name === 'water') return c === 'ocean' ? 'ocean' : 'water'
  if (name === 'waterway') return 'river'
  if (name === 'landcover' && ['wood', 'forest'].includes(c)) return 'forest'
  if (name === 'landcover' && ['sand', 'beach'].includes(c)) return 'beach'
  if (name === 'landuse' && c === 'parking') return 'parking'
  if (
    name === 'park' ||
    (name === 'landcover' && ['wood', 'grass', 'park', 'grassland', 'forest'].includes(c))
  )
    return 'parks'
  if (name === 'transportation') {
    if (['rail', 'transit'].includes(c)) return 'rail'
    if (['motorway', 'trunk'].includes(c)) return 'motorway'
    if (['primary', 'secondary', 'tertiary'].includes(c)) return c
    if (
      ['minor', 'service', 'path', 'track', 'unclassified', 'residential', 'busway', 'raceway'].includes(c))
      return 'residential'
  }
}
function shade(img) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const ctx = canvas.getContext('2d')
  ctx.drawImage(img, 0, 0)
  const pixels = ctx.getImageData(0, 0, 256, 256),
    d = pixels.data
  const h = (i) => 256 * d[i] + d[i + 1] + d[i + 2] / 256
  for (let i = 0; i < d.length - 1024; i += 4) {
    const slope = h(i + 4) + h(i + 1024) - 2 * h(i)
    d[i] = d[i + 1] = d[i + 2] = slope > 0 ? 255 : 0
    d[i + 3] = Math.min(110, Math.abs(slope) * 3)
  }
  d.fill(0, d.length - 1024)
  ctx.putImageData(pixels, 0, 0)
  return canvas.toDataURL()
}
export async function tiles(place, height, ratio, mode, progress, center = [405, 540]) {
  const cos = Math.cos(place.lat * rad)
  // Tiles drop side streets below zoom 13. Zoom 14 adds minor footpaths and driveways,
  // so use it while the download stays reasonable, and never go lower than 13
  // unless a polar map would need thousands of tiles.
  const count = (z) => (((height * 2 ** z) / (40075 * cos) + 1) ** 2) * ratio
  const z =
    mode === 'terrain' ? 10 : mode === 'buildings' || count(14) <= 64 ? 14 : count(13) <= 3000 ? 13 : 12
  const n = 2 ** z
  const size = (40075 * cos * 50) / n
  const x = ((place.lon + 180) / 360) * n + (center[0] - 405) / size
  const y = ((1 - Math.asinh(Math.tan(place.lat * rad)) / Math.PI) / 2) * n + (center[1] - 540) / size
  const dy = (height * 25) / size,
    dx = dy * ratio
  const queue = []
  for (let i = Math.floor(x - dx); i <= x + dx; i++)
    for (let j = Math.floor(y - dy); j <= y + dy; j++) queue.push([i, j])
  if (mode !== 'map' && queue.length > 64) throw Error('Zoom in for this layer. Try a map height below 6 km.')
  if (mode !== 'terrain' && !template) {
    const r = await fetch('https://tiles.openfreemap.org/planet', { signal: AbortSignal.timeout(10000) })
    template = (await r.json()).tiles[0]
    if (!template.startsWith('https://tiles.openfreemap.org/')) throw Error('Unknown map source')
  }
  const result = {},
    total = queue.length
  let done = 0
  async function worker() {
    while (queue.length) {
      const [i, j] = queue.shift()
      const left = center[0] + (i - x) * size,
        top = center[1] + (j - y) * size
      const url =
        mode === 'terrain'
          ? 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'
          : template
      const response = await cached(
        url
          .replace('{z}', z)
          .replace('{x}', (i + n) % n)
          .replace('{y}', j),
      )
      if (mode === 'terrain') {
        const image = await createImageBitmap(await response.blob())
        ;(result.terrain ??= []).push({ left, top, size, src: shade(image) })
        image.close()
      } else {
        const tile = new VectorTile(new Pbf(new Uint8Array(await response.arrayBuffer())))
        for (const [name, layer] of Object.entries(tile.layers)) {
          if (
            mode === 'buildings'
              ? name !== 'building'
              : !['transportation', 'water', 'waterway', 'park', 'landcover', 'landuse'].includes(name)
          )
            continue
          for (let k = 0; k < layer.length; k++) {
            const f = layer.feature(k),
              key = tileLayer(name, f.properties.class)
            if (!key) continue
            const scale = size / f.extent
            for (const line of f.loadGeometry()) {
              const d = trace(line.map((p) => [(left + p.x * scale) * 10, (top + p.y * scale) * 10]))
              ;(result[key] ??= []).push(d)
            }
          }
        }
      }
      progress(++done, total)
    }
  }
  await Promise.all(Array.from({ length: 12 }, worker))
  prune().catch(() => {})
  for (const key in result) if (key !== 'terrain') result[key] = result[key].join('')
  return result
}
