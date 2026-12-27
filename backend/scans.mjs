import { execFile } from 'node:child_process'
import sharp from 'sharp'

const mib = 1024 * 1024
const edge = 2000
const png = Buffer.from('89504e470d0a1a0a', 'hex')
const jpeg = Buffer.from('ffd8ff', 'hex')
const end = Buffer.from('ffd9', 'hex')
let active = 0

export class ScanError extends Error {}

function check(ok, message = 'Use a complete JPEG, PNG or PDF matching the selected file type.') {
  if (!ok) throw new ScanError(message)
}

function stillPng(bytes) {
  check(bytes.subarray(0, 8).equals(png))
  // Reject APNG rather than silently dropping every frame after the first.
  let pos = 8
  while (pos + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(pos)
    const chunk = bytes.toString('latin1', pos + 4, pos + 8)
    check(chunk !== 'acTL', 'Upload a still PNG image.')
    pos += 12 + length
    if (chunk === 'IEND') return check(length === 0 && pos === bytes.length)
  }
  throw new ScanError('The PNG is incomplete.')
}

async function photo(bytes, type) {
  if (type === 'jpeg') check(bytes.subarray(0, 3).equals(jpeg) && bytes.subarray(-2).equals(end))
  else stillPng(bytes)
  const image = sharp(bytes, { limitInputPixels: 24_000_000, failOn: 'warning' })
  const info = await image.metadata()
  check(info.format === type && (info.pages ?? 1) === 1)
  check(
    Math.max(info.width, info.height) <= 10000,
    'Use an image no wider or taller than 10,000 pixels.',
  )
  // Re-encode only pixels. Apply orientation before dropping camera and location metadata.
  return image
    .autoOrient()
    .flatten({ background: 'white' })
    .resize({ width: edge, height: edge, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 86 })
    .timeout({ seconds: 4 })
    .toBuffer()
}

// On Linux, limit each Poppler process and pass bytes through pipes. No uploaded filenames,
// inherited secrets, shell commands, or saved PDF files. Never forward decoder diagnostics.
function poppler(command, args, input, maxBuffer, deadline) {
  return new Promise((resolve, reject) => {
    const timeout = deadline - Date.now()
    if (timeout <= 0) return reject(new ScanError('This PDF took too long. Try a simpler scan.'))
    const child = execFile(
      '/usr/bin/prlimit',
      [
        '--as=536870912',
        '--cpu=3',
        '--core=0',
        '--fsize=0',
        '--nofile=96',
        '--',
        '/usr/bin/' + command,
        ...args,
        '-',
      ],
      {
        env: { LC_ALL: 'C', HOME: '/nonexistent' },
        cwd: '/',
        encoding: 'buffer',
        timeout,
        maxBuffer,
        killSignal: 'SIGKILL',
      },
      (error, stdout, stderr) => {
        // The read-only process can still render fonts when Fontconfig cannot save a cache.
        const warnings = stderr
          .toString()
          .split('\n')
          .some(line => line && line !== 'Fontconfig error: No writable cache directories')
        if (error || warnings || !stdout.length)
          reject(new ScanError('Use an intact, unencrypted PDF without scripts.'))
        else resolve(stdout)
      },
    )
    child.stdin.on('error', () => reject(new ScanError('Unable to read the PDF.')))
    child.stdin.end(input)
  })
}

async function pdf(bytes) {
  check(/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(bytes.toString('latin1', 0, 10)))
  check(/%%EOF[\r\n \t]*$/.test(bytes.subarray(-1024).toString('latin1')))
  const deadline = Date.now() + 8000
  const data = await poppler('pdfinfo', ['-f', '1', '-l', '6'], bytes, 65536, deadline)
  const info = data.toString('latin1')
  // Metadata can contain line breaks. Require exactly one unambiguous answer per field.
  const field = name => {
    const lines = info.split('\n').filter(line => line.startsWith(name + ':'))
    check(lines.length === 1)
    return lines[0].slice(name.length + 1).trim()
  }
  check(
    field('Encrypted') === 'no' && field('JavaScript') === 'no',
    'Use an unencrypted PDF without scripts.',
  )
  const count = Number(field('Pages'))
  check(Number.isInteger(count) && count >= 1 && count <= 5, 'Upload a PDF with one to five pages.')
  const sizes = [...info.matchAll(/^Page +\d+ size: +([\d.]+) x ([\d.]+) pts/gm)]
  check(
    sizes.length === count && sizes.every(([, x, y]) => [+x, +y].every(n => n >= 1 && n <= 14400)),
    'Use standard PDF page sizes.',
  )
  const pages = []
  let remaining = 8 * mib
  for (let i = 1; i <= count; i++) {
    const page = await poppler(
      'pdftoppm',
      [
        '-f',
        String(i),
        '-l',
        String(i),
        '-singlefile',
        '-scale-to',
        String(edge),
        '-jpeg',
        '-jpegopt',
        'quality=85',
      ],
      bytes,
      Math.min(remaining, 5 * mib),
      deadline,
    )
    check(page.subarray(0, 3).equals(jpeg) && page.subarray(-2).equals(end))
    pages.push(page)
    remaining -= page.length
    check(remaining > 0 || i === count, 'Choose a smaller PDF.')
  }
  return pages
}

/**
 * Return only static, metadata-free JPEG pages. Refuse work beyond the local decoder budget.
 * @param {Buffer} bytes
 * @param {string} contentType
 * @returns {Promise<Buffer[]>}
 */
export async function normalizeScan(bytes, contentType) {
  check(
    Buffer.isBuffer(bytes) && bytes.length > 0 && bytes.length <= 5 * mib,
    'Select a non-empty file up to 5 MiB.',
  )
  check(active < 2, 'Document processing is busy. Try again shortly.')
  active++
  try {
    if (contentType === 'application/pdf') return await pdf(bytes)
    check(contentType === 'image/jpeg' || contentType === 'image/png')
    return [await photo(bytes, contentType.slice(6))]
  } catch (error) {
    if (error instanceof ScanError) throw error
    throw new ScanError('Check that the file is complete and any photo is at most 24 megapixels.')
  } finally {
    active--
  }
}
