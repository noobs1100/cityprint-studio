import { zipSync } from './vendor.js'
export function save(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
// Insert a PNG pHYs chunk after IHDR and remove the canvas default density.
async function density(blob, dpi) {
  const bytes = new Uint8Array(await blob.arrayBuffer()),
    v = new DataView(bytes.buffer)
  const chunk = new Uint8Array(21),
    view = new DataView(chunk.buffer)
  view.setUint32(0, 9)
  chunk.set([112, 72, 89, 115], 4)
  for (const i of [8, 12]) view.setUint32(i, Math.round(dpi / 0.0254))
  chunk[16] = 1
  let crc = -1
  for (const byte of chunk.slice(4, 17)) {
    crc ^= byte
    for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  view.setUint32(17, ~crc)
  const parts = [bytes.slice(0, 33), chunk]
  for (let i = 33; i < bytes.length;) {
    const end = i + 12 + v.getUint32(i)
    if (v.getUint32(i + 4) !== 0x70485973) parts.push(bytes.subarray(i, end))
    i = end
  }
  return new Blob(parts, { type: 'image/png' })
}
export function vector(svg) {
  return new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' })
}
export async function raster(svg, width, height, dpi = 300) {
  const img = new Image(),
    url = URL.createObjectURL(vector(svg))
  const c = document.createElement('canvas')
  try {
    img.src = url
    await img.decode()
    c.width = width || img.naturalWidth
    c.height = height || img.naturalHeight
    const ctx = c.getContext('2d')
    ctx.drawImage(img, 0, 0, c.width, c.height)
    if (!ctx.getImageData(0, 0, 1, 1).data[3]) throw Error('Image too large')
    const png = await new Promise((resolve) => c.toBlob(resolve))
    if (!png) throw Error('Could not encode PNG')
    return width ? png : density(png, dpi)
  } finally {
    URL.revokeObjectURL(url)
    c.width = c.height = 0
  }
}
export async function archive(files) {
  const data = {}
  for (const [name, blob] of files) data[name] = new Uint8Array(await blob.arrayBuffer())
  return new Blob([zipSync(data, { level: 1 })], { type: 'application/zip' })
}
