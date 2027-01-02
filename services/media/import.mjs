import {execFile} from 'node:child_process'
import {mkdir, mkdtemp, rename, rm, stat} from 'node:fs/promises'
import {dirname, extname, isAbsolute, join} from 'node:path'
import {promisify} from 'node:util'

const run = promisify(execFile)
const path = ['/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].filter(Boolean).join(':')
const format = '请选择含一条视频轨和至多一条音轨的 MP4 文件，分辨率需为 1344×768，24 帧/秒，共 124 帧。'
// Force the local MOV/MP4 demuxer. Never follow external track references or playlists.
const local = ['-protocol_whitelist', 'file', '-f', 'mov', '-enable_drefs', '0']

async function execute(tool, args, signal) {
  try {
    const {stdout} = await run(tool, ['-v', 'error', ...args], {
      env: {PATH: path},
      signal, killSignal: 'SIGKILL', timeout: 120_000,
    })
    return stdout
  } catch (error) {
    if (signal?.aborted) throw new DOMException('导入已取消。', 'AbortError')
    if (error.code === 'ENOENT') throw Error('未找到 FFmpeg 或 ffprobe，请先安装 FFmpeg。')
    if (error.killed) throw Error('处理视频超时，请重试。')
    throw Error(tool === 'ffprobe' ? format : '无法生成预览，请检查视频是否完整以及可用磁盘空间。')
  }
}

export async function audioCodec(file, signal) {
  if (!isAbsolute(file) || extname(file).toLowerCase() !== '.mp4' ||
      !(await stat(file).catch(() => null))?.isFile()) throw Error(format)
  const {streams} = JSON.parse(await execute('ffprobe', [
    ...local, '-show_entries', 'stream=codec_type,codec_name', '-of', 'json', file,
  ], signal))
  if (!Array.isArray(streams)) throw Error(format)
  const video = streams.filter(s => s.codec_type === 'video')
  const audio = streams.filter(s => s.codec_type === 'audio')
  if (video.length !== 1 || audio.length > 1 || streams.length !== 1 + audio.length ||
      audio.some(s => !s.codec_name)) throw Error('MP4 必须含一条视频轨，最多可带一条可识别的音轨。')
  return audio[0]?.codec_name
}

async function input(file, signal) {
  const audio = await audioCodec(file, signal)
  const {streams, packets} = JSON.parse(await execute('ffprobe', [
    ...local, '-select_streams', 'v', '-read_intervals', '%+#125', '-show_entries',
    'stream=codec_type,width,height,nb_frames,avg_frame_rate:stream_side_data=rotation:packet=pts_time',
    '-of', 'json', file,
  ], signal))
  const video = streams?.[0]
  // Frame counts and average FPS alone do not guarantee matching presentation times.
  const times = packets?.map(packet => Number(packet.pts_time)).sort((a, b) => a - b)
  if (streams?.length !== 1 || video.codec_type !== 'video' || video.width !== 1344 ||
      video.height !== 768 || video.nb_frames !== '124' || video.avg_frame_rate !== '24/1' ||
      video.side_data_list?.some(data => data.rotation) || times?.length !== 124 ||
      !times.every((time, i) => Math.abs(time - i / 24) < 0.000001)) throw Error(format)
  return {args: [...local, '-i', file], audio}
}

async function render(args, output, signal) {
  if (!isAbsolute(output)) throw Error('请使用本地预览目录。')
  await execute('ffmpeg', ['-nostdin', '-xerror', '-n', ...args, output], signal)
}

export async function makeStrip(inputFile, output, signal) {
  const {args} = await input(inputFile, signal)
  await render([...args, '-map', '0:v:0', '-vf',
    'fps=4,scale=112:64:flags=lanczos,tile=20x1', '-frames:v', '1', '-q:v', '2'], output, signal)
}

export function comparisonOptions(before, after) {
  // The result owns the soundtrack. Never mix in a second copy of the source.
  const codec = after ?? before
  return ['-filter_complex', '[0:v:0][1:v:0]hstack=inputs=2:shortest=1[pair]', '-map', '[pair]',
    ...(codec ? ['-map', after ? '1:a:0' : '0:a:0', '-c:a', codec === 'aac' ? 'copy' : 'aac'] : []),
    '-t', String(124 / 24), '-c:v', 'libx264', '-crf', '12',
    '-preset', 'fast', '-g', '12', '-pix_fmt', 'yuv420p', '-movflags', '+faststart']
}

export async function makeComparison(source, result, output, signal) {
  const before = await input(source, signal)
  const after = await input(result, signal)
  await render([...before.args, ...after.args, ...comparisonOptions(before.audio, after.audio)], output, signal)
}

export async function importPair({source, result, directory, signal}) {
  if (!isAbsolute(directory)) throw Error('请使用本地预览目录。')
  let temp
  try {
    const parent = dirname(directory)
    await mkdir(parent, {recursive: true})
    temp = await mkdtemp(join(parent, '.import-'))
    await makeComparison(source, result, join(temp, 'comparison.mp4'), signal)
    await makeStrip(source, join(temp, 'before.jpg'), signal)
    await makeStrip(result, join(temp, 'after.jpg'), signal)
    signal?.throwIfAborted()
    await rename(temp, directory)
  } catch (error) {
    if (temp) await rm(temp, {recursive: true, force: true})
    if (signal?.aborted) throw new DOMException('导入已取消。', 'AbortError')
    if (error.code) throw Error('无法保存预览，请检查目标目录是否为空且可写。')
    throw error
  }
}
