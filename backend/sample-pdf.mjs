// Synthetic pages, each a different width, with a valid byte-offset table.
export function pdf(count, encrypted = false) {
  const kids = Array.from({ length: count }, (_, i) => 3 + i + ' 0 R')
  const content = 'BT /F1 12 Tf 20 200 Td (Example invoice) Tj ET'
  const resources =
    '/Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >>'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + count + ' /Kids [' + kids.join(' ') + '] >>',
    ...kids.map(
      (_, i) =>
        '<< /Type /Page /Parent 2 0 R ' +
        (encrypted ? '/Resources <<>>' : resources + ' /Contents ' + (count + 3) + ' 0 R') +
        ' /MediaBox [0 0 ' +
        (200 + 50 * i) +
        ' 500] >>',
    ),
  ]
  if (!encrypted)
    objects.push('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream')
  let extra = ''
  if (encrypted) {
    // Test-only encryption dictionary for a document that opens with the empty user password.
    const id = '<6332616364343030633834356536313264643731346632383138623066326431>'
    objects.push(
      '<< /V 2 /R 3 /Length 128 /P 4294967292 /Filter /Standard ' +
        '/O <29d6f3b9b6e60dbbb553ddf4ac0aa467e516425a947982df9b74a54bcbd4919f> ' +
        '/U <c07b22e414eb65a58f0e719eeabca89e28bf4e5e4e758a4164004e56fffa0108> >>',
    )
    extra = ' /ID [ ' + id + ' ' + id + ' ] /Encrypt ' + objects.length + ' 0 R'
  }
  let doc = '%PDF-1.4\n'
  let xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  for (const [idx, obj] of objects.entries()) {
    xref += String(doc.length).padStart(10, '0') + ' 00000 n \n'
    doc += String(idx + 1) + ' 0 obj\n' + obj + '\nendobj\n'
  }
  return Buffer.from(
    doc +
      xref +
      'trailer\n<< /Root 1 0 R /Size ' +
      (objects.length + 1) +
      extra +
      ' >>\nstartxref\n' +
      doc.length +
      '\n%%EOF\n',
  )
}
