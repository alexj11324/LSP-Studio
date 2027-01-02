import { useState } from 'react'
import { ArrowCounterClockwise } from '@phosphor-icons/react'
import { regionName } from './logic'
import type { Inputs, Spec } from './types'

function Numbers({
  label,
  names,
  values,
  set,
}: {
  label: string
  names: string[]
  values: number[]
  set: (values: number[]) => void
}) {
  const [focused, focus] = useState(-1)
  return (
    <div className="numbers">
      {values.map((v, i) => (
        <label key={i}>
          {names[i]}
          <input
            type="number"
            required
            aria-label={label + ' ' + names[i]}
            min={0}
            max={names[i] === '帧' ? 123 : 1}
            step={names[i] === '帧' ? 1 : 'any'}
            title={String(v)}
            onFocus={() => focus(i)}
            onBlur={() => focus(-1)}
            value={Number.isFinite(v) ? (i === focused ? v : Number(v.toFixed(4))) : ''}
            onChange={(e) => {
              const next = [...values]
              next[i] = e.currentTarget.valueAsNumber
              set(next)
            }}
          />
        </label>
      ))}
    </div>
  )
}
const sides = ['左', '上', '右', '下']

export function Parameters({
  spec,
  inputs,
  apply,
  report,
}: {
  spec: Spec
  inputs: Inputs
  apply: (value: Inputs) => Promise<void>
  report: (msg: string) => void
}) {
  const [draft, set] = useState(inputs)
  const [busy, wait] = useState(false)
  const [error, fail] = useState('')
  const changed = JSON.stringify(draft) !== JSON.stringify(inputs)
  async function submit() {
    wait(true)
    fail('')
    try {
      await apply(draft)
      report('已更新参数草稿，当前成片未改变。')
    } catch (e) {
      fail((e as Error).message)
    } finally {
      wait(false)
    }
  }
  return (
    <form
      className="parameters"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <div className="fields">
        <div className="spec">
          <strong>
            {spec.capability} <small>v{spec.version}</small>
          </strong>
          <span>
            {spec.model.split('/').pop()} · {draft.resolution}
          </span>
        </div>
        {draft.regions.map((r, i) => {
          const name = regionName(r.name)
          function patch(partial: Partial<typeof r>) {
            set({ ...draft, regions: draft.regions.map((a, k) => (k === i ? { ...a, ...partial } : a)) })
          }
          return (
            <fieldset key={i}>
              <legend>{name}</legend>
              <div className="amount">
                <span>噪声强度</span>
                <input
                  type="number"
                  min={0}
                  max={1}
                  step="any"
                  required
                  aria-label={name + '强度'}
                  value={Number.isFinite(r.noise) ? r.noise : ''}
                  onChange={(e) => patch({ noise: e.target.valueAsNumber })}
                />
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step="0.01"
                value={r.noise || 0}
                aria-label={name + '噪声滑块'}
                onChange={(e) => patch({ noise: e.target.valueAsNumber })}
              />
              <Numbers label={name} names={sides} values={r.box} set={(box) => patch({ box })} />
            </fieldset>
          )
        })}
        {draft.path.length > 0 && (
          <fieldset>
            <legend>运镜关键点</legend>
            {draft.path.map((v, i) => (
              <Numbers
                key={i}
                label={'关键点 ' + (i + 1)}
                names={['时间', 'X', 'Y']}
                values={v}
                set={(point) => set({ ...draft, path: draft.path.map((p, j) => (i === j ? point : p)) })}
              />
            ))}
          </fieldset>
        )}
        <fieldset>
          <legend>主体范围</legend>
          <Numbers
            label="主体"
            names={sides}
            values={draft.target_region}
            set={(target_region) => set({ ...draft, target_region })}
          />
        </fieldset>
        {draft.protect.length > 0 && (
          <fieldset>
            <legend>保护轨迹</legend>
            {draft.protect.map((v, i) => (
              <Numbers
                key={i}
                label={'保护 ' + (i + 1)}
                names={['帧', ...sides]}
                values={v}
                set={(p) => set({ ...draft, protect: draft.protect.map((old, k) => (k === i ? p : old)) })}
              />
            ))}
          </fieldset>
        )}
        <label className="prompt">
          生成提示词
          <textarea
            required
            rows={6}
            maxLength={1000}
            value={draft.prompt}
            onChange={(e) => set({ ...draft, prompt: e.target.value })}
          />
        </label>
        <button className="reset" type="button" onClick={() => set(spec.inputs)}>
          <ArrowCounterClockwise />
          恢复示例参数
        </button>
      </div>
      <div className="apply-bar">
        {error && (
          <div className="feedback" role="alert">
            {error}
          </div>
        )}
        <span>修改会保存为 SDK 草稿。预览仍为已有成片。</span>
        <button className="primary" disabled={busy || !changed}>
          {busy ? '正在校验…' : '校验并应用'}
        </button>
      </div>
    </form>
  )
}
