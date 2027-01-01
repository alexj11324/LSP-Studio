import type { Inputs, Project, Reply } from './types'

export function timecode(frame: number, fps: number) {
  const seconds = Math.floor(frame / fps)
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60, frame % fps]
    .map((t) => String(t).padStart(2, '0'))
    .join(':')
}

export function changes(before: Inputs, after: Inputs) {
  const rows: { label: string; from: string; to: string }[] = []
  const labels = {
    prompt: '提示词',
    target_region: '主体范围',
    protect: '保护轨迹',
    regions: '编辑区域',
    path: '相机路径',
  }
  const noiseOnly =
    before.regions.length === after.regions.length &&
    before.regions.every(
      (region, i) =>
        region.name === after.regions[i].name && String(region.box) === String(after.regions[i].box),
    )
  for (const key of Object.keys(labels) as (keyof typeof labels)[]) {
    const a = before[key],
      b = after[key]
    if (JSON.stringify(a) === JSON.stringify(b)) continue
    if (key === 'regions' && noiseOnly) {
      after.regions.forEach((r, i) => {
        const from = before.regions[i].noise
        if (from !== r.noise)
          rows.push({ label: regionName(r.name), from: String(from), to: String(r.noise) })
      })
    } else {
      rows.push({
        label: labels[key],
        from: typeof a === 'string' ? a : JSON.stringify(a),
        to: typeof b === 'string' ? b : JSON.stringify(b),
      })
    }
  }
  return rows
}
export function regionName(name: string) {
  return name === 'western sky' ? '西侧天空' : name === 'eastern sky' ? '东侧天空' : name
}

// Offline shortcuts are deliberately explicit. Free-form requests use the selected CLI.
export function shortcut(text: string, project: Project): Reply | undefined {
  const match = text.match(/^(?:跳到|定位到|查看|对比|跳转到|看一下|到)?\s*第?\s*(\d+)\s*帧[。！]?$/)
  if (match) {
    const frame = Number(match[1])
    if (frame >= project.frameCount) throw Error('请输入 0 到 ' + (project.frameCount - 1) + ' 之间的帧号。')
    return { action: 'seek', frame, reply: '已定位到第 ' + frame + ' 帧。' }
  }
  if (text === '播放' || text === '继续播放') return { action: 'play', reply: '开始播放。' }
  if (text === '暂停') return { action: 'pause', reply: '已暂停。' }
}

export function localEdit(text: string, inputs: Inputs): Reply {
  if (text === '查看当前参数')
    return {
      action: 'none',
      reply: inputs.regions.length
        ? inputs.regions.map((r) => regionName(r.name) + '的噪声强度为 ' + r.noise).join('，') + '。'
        : '当前相机路径包含 ' + inputs.path.length + ' 个关键点，可在参数面板里修改。',
    }
  const m = text.match(
    /^(?:把|将)?(西侧|东侧|左边|右边)(?:天空)?(?:的)?(?:噪声|噪声强度|强度)?(?:改为|改成|设为|调整为|调至)\s*(\d+(?:\.\d+)?)[。]?$/,
  )
  if (m && inputs.regions.length) {
    const name = ['西侧', '左边'].includes(m[1]) ? 'western sky' : 'eastern sky'
    const regions = inputs.regions.map((r) => (r.name === name ? { ...r, noise: Number(m[2]) } : r))
    return { action: 'edit', inputs: { ...inputs, regions }, reply: '' }
  }
  throw Error(
    '本地指令支持跳帧、播放、暂停、查看参数和调整天空噪声。自由对话请选择已登录的 Codex 或 Claude Code。',
  )
}

export type AppliedEdit = { before: Inputs; after: Inputs }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// Revert just this turn. A later manual edit to another region should survive;
// a change to the same field makes the whole reversal unavailable.
export function revertTurn({ before, after }: AppliedEdit, current: Inputs): Inputs | null {
  const next = { ...current }
  for (const key of ['prompt', 'path', 'target_region', 'protect', 'regions'] as const) {
    if (same(before[key], after[key])) continue
    const ids = (i: Inputs) => i.regions.map((r) => r.name)
    if (key === 'regions' && same(ids(before), ids(after)) && same(ids(after), ids(current))) {
      next.regions = current.regions.map((r) => ({ ...r }))
      for (const [i, r] of next.regions.entries()) {
        for (const attr of ['box', 'noise'] as const) {
          if (same(before.regions[i][attr], after.regions[i][attr])) continue
          if (!same(r[attr], after.regions[i][attr])) return null
          Object.assign(r, { [attr]: before.regions[i][attr] })
        }
      }
    } else {
      if (!same(current[key], after[key])) return null
      Object.assign(next, { [key]: before[key] })
    }
  }
  return next
}
