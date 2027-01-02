import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'

// Chromium needs byte ranges to seek in media served by an Electron protocol.
export async function videoResponse(file, request) {
  const { size } = await stat(file)
  const header = request.headers.get('range')
  let start = 0,
    end = size - 1
  if (header) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(header)
    if (match?.[1]) {
      start = Number(match[1])
      if (match[2]) end = Math.min(end, Number(match[2]))
    } else if (match?.[2]) start = Math.max(0, size - Number(match[2]))
    else start = size
    if (start > end)
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
  }
  const headers = new Headers({
    'Content-Type': 'video/mp4',
    'Accept-Ranges': 'bytes',
    'Content-Length': String(end - start + 1),
  })
  if (header) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(file, { start, end }))
  return new Response(body, { status: header ? 206 : 200, headers })
}
