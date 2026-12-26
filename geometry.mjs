// Points in tenths of a poster unit (2 m), written as compact relative steps.
export function trace(points) {
  let [x, y] = points[0].map(Math.round)
  let d = 'M' + x / 10 + ',' + y / 10
  let open = false
  for (const p of points.slice(1)) {
    const a = Math.round(p[0]), b = Math.round(p[1])
    if (a === x && b === y) continue
    const dx = (a - x) / 10, dy = (b - y) / 10
    d += (open ? (dx < 0 ? '' : ' ') : 'l') + dx + (dy < 0 ? '' : ',') + dy
    open = true
    x = a
    y = b
  }
  return d
}
// Local equirectangular projection, 50 poster units per km.
export function project(elements, lat, lon) {
  const layers = {parks:[], water:[], river:[], residential:[], tertiary:[], secondary:[], primary:[], motorway:[]}
  const dx = 5566 * Math.cos(lat * Math.PI / 180)
  for (const {tags:t,geometry:g} of elements) {
    if (!g?.length || !t || t.highway === 'construction') continue
    const road = t.highway?.replace('_link','')
    let key = 'residential'
    if (road) {
      if (road === 'trunk' || road === 'motorway') key = 'motorway'
      else if (['primary','secondary','tertiary'].includes(road)) key = road
    } else if (t.waterway === 'river') key = 'river'
    else if (t.natural === 'water' || t.waterway === 'riverbank') key = 'water'
    else if (t.leisure === 'park' || t.landuse === 'grass') key = 'parks'
    else continue
    layers[key].push(trace(g.map(p => [4050+(p.lon-lon)*dx*10, 5400+(lat-p.lat)*55660])))
  }
  return Object.fromEntries(Object.entries(layers).map(([key,paths])=>[key,paths.join('')]))
}
