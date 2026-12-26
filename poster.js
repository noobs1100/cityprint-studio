export const widths = {
  rail: 0.65,
  river: 1.4,
  residential: 0.48,
  tertiary: 0.9,
  secondary: 1.15,
  primary: 1.45,
  motorway: 1.7,
}
export const layers = [
  'ocean',
  'parks',
  'forest',
  'beach',
  'parking',
  'water',
  'buildings',
  'river',
  'rail',
  'residential',
  'tertiary',
  'secondary',
  'primary',
  'motorway',
]
export function colors(t) {
  return {
    ocean: t.ocean || t.water,
    buildings: t.buildings || t.road_residential,
    forest: t.parks,
    beach: '#eddaa2',
    parking: t.road_residential,
    rail: t.text,
    river: t.water,
    ...t,
  }
}
export const colorKey = (k) => (widths[k] && k !== 'rail' && k !== 'river' ? 'road_' + k : k)
export function esc(s) {
  return String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
export function point({ lat, lon }, place) {
  return [
    405 + (lon - place.lon) * 5566 * Math.cos((place.lat * Math.PI) / 180),
    540 + (place.lat - lat) * 5566,
  ]
}
export function position([x, y], place) {
  return {
    lat: place.lat + (540 - y) / 5566,
    lon: place.lon + (x - 405) / (5566 * Math.cos((place.lat * Math.PI) / 180)),
  }
}
export function printSize(s) {
  return (
    !!s.format && !['1080,1080', '1080,1920', '1920,1080', '3840,2160', '2160,3840'].includes(s.format)
  )
}
export function dimensions(s) {
  const [a, b] = s.ratio.split(':').map(Number)
  const u = 4800 / Math.max(a, b)
  let [w, h] = s.format ? s.format.split(',').map(Number) : [a * u, b * u]
  if (s.format && s.flip) [w, h] = [h, w]
  const factor = printSize(s) ? s.dpi / 300 : 1
  w *= factor
  h *= factor
  const bleed = printSize(s) && s.bleed ? s.dpi / 4 : 0
  return [Math.round(w + bleed), Math.round(h + bleed)]
}
export function frame(s) {
  const [w, h] = dimensions(s),
    width = (1080 * w) / h,
    scale = 216 / s.area
  return { w, h, width, scale, x: 405 - width / 2 }
}
export function render(data, place, s, t) {
  const { width, w, h, x, scale } = frame(s)
  const cx = s.cx,
    cy = s.cy
  const c = colors({ ...t, ...s.custom })
  const plot = t.name.includes('Plotter')
  const art = t.group === 'PrettyMaps'
  const classic = art && ['Default', 'Barcelona', 'Heerhugowaard'].includes(t.name)
  const dots = ['parks', 'water', 'ocean', 'beach']
  const dotInk = { water: '#9bc3d4', ocean: '#9bc3d4', parks: '#a7c497', beach: '#d4d196' }
  const pitch = 9 / scale
  const patterns = dots
    .map(
      (k) =>
        `<pattern id="dots-${k}" patternUnits="userSpaceOnUse" width="${pitch}" height="${pitch}"><rect width="${pitch}" height="${pitch}" fill="${c[k]}"/><circle cx="${pitch / 2}" cy="${pitch / 2}" r="${pitch * 0.32}" fill="${classic ? dotInk[k] : c.text}" opacity="${classic ? 1 : 0.18}"/></pattern>`,
    )
    .join('')

  // Below 1:1 fine lines shrink slower than the map, so side streets stay visible.
  // The thick PrettyMaps roads shrink faster, so neighbouring streets stay apart.
  const thin = Math.min(1, scale)
  const roadsOnly = t.group === 'City Roads'
  const paths = s.order
    .map((k) => {
      const d = data[k]
      if (
        !d ||
        s.hidden.includes(k) ||
        (roadsOnly && !['motorway', 'primary', 'secondary', 'tertiary', 'residential'].includes(k))
      )
        return ''
      const line = widths[k],
        color =
          classic && line && !['rail', 'river'].includes(k) && !s.custom[colorKey(k)]
            ? '#2f3737'
            : c[colorKey(k)]
      const thickness =
        (classic && line && k !== 'river'
          ? (line * 3.8 * thin ** 1.4) / scale
          : (roadsOnly ? 0.7 : line) / (scale > 1 ? scale ** 0.6 : thin ** 0.5)) *
        s.weight *
        (s.sizes[k] || 1)
      // Areas are cut at tile edges. Filling over the outline hides those cuts.
      const cover = (plot || art) && !line && k !== 'buildings'
      const fill = plot ? (cover ? c.bg : 'none') : dots.includes(k) && s.hatch ? 'url(#dots-' + k + ')' : color
      if (k === 'buildings' && s.mosaic && !plot) {
        const sets = s.fills.map(() => [])
        d.split('M')
          .slice(1)
          .forEach((p, i) => sets[i % sets.length].push('M' + p))
        return (
          '<g id="buildings" opacity="' +
          (s.opacity[k] ?? 1) +
          '">' +
          sets
            .map(
              (part, i) =>
                '<path d="' +
                part.join('') +
                '" fill="' +
                (i ? s.fills[i] : color) +
                '" stroke="' +
                c.text +
                '" stroke-width="' +
                0.9 / scale +
                '"/>',
            )
            .join('') +
          '</g>'
        )
      }
      const edge =
        art && line && k !== 'river' && !plot && !classic
          ? '<path data-edge="' +
            k +
            '" d="' +
            d +
            '" fill="none" stroke="' +
            c.text +
            '" stroke-width="' +
            thickness * 1.32 +
            '"/>'
          : ''
      return (
        edge +
        '<path opacity="' +
        (s.opacity[k] ?? 1) +
        '" id="' +
        k +
        '" d="' +
        d +
        '" fill="' +
        (line ? 'none' : fill) +
        '" stroke="' +
        (line ? color : plot || art ? c.text : 'none') +
        '" stroke-width="' +
        (line ? thickness : (cover ? 2.9 * thin : 1.45) / scale) +
        '" ' +
        (cover ? 'paint-order="stroke" ' : '') +
        (k === 'rail' ? 'stroke-dasharray="2 2"' : '') +
        '/>'
      )
    })
    .join('')
  const extra = (data.overlays || [])
    .map(
      (d) =>
        '<path fill="none" stroke="' + s.pinColor + '" stroke-width="' + 0.65 / thin ** 0.5 + '" opacity=".65" d="' + d + '"/>',
    )
    .join('')
  const terrain = (data.terrain || [])
    .map(
      ({ left, top, size, src }) =>
        '<image href="' +
        src +
        '" x="' +
        left +
        '" y="' +
        top +
        '" width="' +
        size +
        '" height="' +
        size +
        '"/>',
    )
    .join('')
  const radius = Math.min(width * 0.46, 398)
  // PrettyMaps roads are thick and dark, so their labels need a denser fade.
  // Its circular map sits clear of the labels and gets a soft rim instead.
  const round = art && s.shape === 'Circle'
  // An unlabelled PrettyMaps poster stays edge to edge until text is added.
  const faded = s.fade && (!art || round || s.title || s.subtitle || s.coords)
  const stops = round
    ? [[0.8, 0], [0.92, 0.55], [0.99, 1]]
    : art
      ? [[0, 1], [0.05, 0.8], [0.2, 0], [0.64, 0], [0.74, 0.55], [0.81, 0.93], [0.88, 0.98], [1, 1]]
      : [[0, 1], [0.22, 0], [0.68, 0], [0.88, 0.94], [1, 1]]
  const kind = round ? 'radialGradient' : 'linearGradient'
  const fade =
    '<' + kind + ' id="fade"' + (round ? '' : ' x2="0" y2="100%"') + '>' +
    stops
      .map(([at, alpha]) => `<stop offset="${at}" stop-color="${c.bg}" stop-opacity="${alpha}"/>`)
      .join('') +
    '</' + kind + '>'
  const mask =
    s.shape === 'Circle'
      ? '<circle cx="405" cy="450" r="' + radius + '"/>'
      : s.shape === 'City limits' && data.boundary
        ? '<path fill-rule="evenodd" clip-rule="evenodd" d="' +
          data.boundary +
          '" transform="translate(405 540) scale(' +
          scale +
          ') translate(' +
          -cx +
          ' ' +
          -cy +
          ')"/>'
        : ''
  const pins = s.pins
    .map((p) => {
      const [a, b] = point(p, place)
      return (
        '<g transform="translate(' +
        (405 + (a - cx) * scale) +
        ' ' +
        (540 + (b - cy) * scale) +
        ')"><path d="M0 0 Q-26 -28 0 -32 Q26 -28 0 0Z" fill="' +
        s.pinColor +
        '" stroke="' +
        c.bg +
        '" stroke-width="2"/><circle cy="-21" r="4" fill="' +
        c.bg +
        '"/><text text-anchor="middle" y="-40" font-family="sans-serif" font-weight="bold" font-size="16" stroke="' +
        c.bg +
        '" stroke-width="4" paint-order="stroke" fill="' +
        c.text +
        '">' +
        esc(p.label) +
        '</text></g>'
      )
    })
    .join('')
  const coord = position([cx, cy], place)
  const caption =
    Math.abs(coord.lat).toFixed(4) +
    '° ' +
    (coord.lat < 0 ? 'S' : 'N') +
    ' / ' +
    Math.abs(coord.lon).toFixed(4) +
    '° ' +
    (coord.lon < 0 ? 'W' : 'E')
  const titleY = 920 - (s.ss - 20) * 0.55
  const credit =
    '© OpenStreetMap contributors' +
    (data.tiles ? ' · OpenFreeMap / OpenMapTiles' : '') +
    (terrain ? ' · Terrain Tiles' : '')
  const svg = new DOMParser().parseFromString(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${x} 0 ${width} 1080" role="img" aria-label="Map poster">
 <defs>${fade}
 ${patterns}
 <clipPath id="clip">${mask}</clipPath></defs>
 <rect id="background" x="${x}" width="${width}" height="1080" fill="${c.bg}"/>
 <g ${mask ? 'clip-path="url(#clip)"' : ''}><g id="roads" transform="translate(405 540) scale(${scale}) translate(${-cx} ${-cy})" stroke-linejoin="round" stroke-linecap="round">${paths}${extra}${terrain}</g></g>
 ${
   !faded
     ? ''
     : round
       ? '<circle cx="405" cy="450" r="' + (radius + 1) + '" fill="url(#fade)"/>'
       : '<rect x="' + x + '" width="' + width + '" height="1080" fill="url(#fade)"/>'
 }
 <g id="markers">${pins}</g>
 <g text-anchor="middle" font-family="${s.font}" fill="${c.text}"><g id="caption" transform="translate(${s.tx} ${s.ty})">
 <text id="heading" x="405" y="${titleY}" font-size="${s.ts}" font-weight="bold" letter-spacing="13">${esc(s.title.toUpperCase())}</text>
 ${s.title && s.subtitle ? '<path d="M325 944h160" stroke="' + c.text + '"/>' : ''}
 <text id="country" x="405" y="${976 + (s.ss - 20) * 0.5}" font-size="${s.ss}" letter-spacing="3">${esc(s.subtitle.toUpperCase())}</text>
 <text id="location" x="405" y="1018" font-size="14">${s.coords ? caption : ''}</text>
 </g><text x="${391 + width / 2}" y="1067" font-size="10" text-anchor="end" stroke="${c.bg}" stroke-width="2" paint-order="stroke">${credit}</text></g></svg>`,
    'image/svg+xml',
  ).documentElement
  if (svg.localName !== 'svg') throw Error('Poster could not be rendered')
  const ctx = document.createElement('canvas').getContext('2d')
  for (const [id, size, space] of [
    ['heading', s.ts, 13],
    ['country', s.ss, 3],
  ]) {
    const e = svg.querySelector('#' + id)
    ctx.font = (id === 'heading' ? 'bold ' : '') + size + 'px ' + s.font
    const factor = Math.min(
      1,
      (width * 0.86) / (ctx.measureText(e.textContent).width + e.textContent.length * space || 1),
    )
    e.setAttribute('font-size', size * factor)
    e.setAttribute('letter-spacing', space * factor)
  }
  return document.adoptNode(svg)
}
