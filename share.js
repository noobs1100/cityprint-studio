// Build a local draft. The user chooses a recipient and sends it in a mail app.
export async function emailDraft(file) {
  const url = await new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result)
    r.onerror = reject
    r.readAsDataURL(file)
  })
  const encoded = url
    .split(',')[1]
    .match(/.{1,76}/g)
    .join('\r\n')
  const id = 'cityprint-' + crypto.randomUUID()
  return new Blob(
    [
      [
        'X-Unsent: 1',
        'Subject: My Cityprint map poster',
        'MIME-Version: 1.0',
        'Content-Type: multipart/mixed; boundary="' + id + '"',
        '',
        '--' + id,
        'Content-Type: text/plain; charset=utf-8',
        '',
        'Made with Cityprint. The map is attached.',
        '',
        '--' + id,
        'Content-Type: image/png',
        'Content-Disposition: attachment; filename="cityprint.png"',
        'Content-Transfer-Encoding: base64',
        '',
        encoded,
        '--' + id + '--',
        '',
      ].join('\r\n'),
    ],
    { type: 'message/rfc822' },
  )
}
