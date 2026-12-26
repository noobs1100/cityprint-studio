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
    layers[key].push('M'+g.map(p => Math.round(405+(p.lon-lon)*dx)+','+Math.round(540+(lat-p.lat)*5566)).join(' '))
  }
  return Object.fromEntries(Object.entries(layers).map(([key,paths])=>[key,paths.join('')]))
}
