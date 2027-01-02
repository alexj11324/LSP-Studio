export type Project = {
  id: string
  example: string
  title: string
  video: string
  before: string
  after: string
  fps: number
  frameCount: number
}
export type Inputs = {
  prompt: string
  resolution: string
  target_region: number[]
  protect: number[][]
  regions: { name: string; box: number[]; noise: number }[]
  path: number[][]
}
export type Spec = {
  capability: string
  version: string
  steps: number
  model: string
  digest: string
  inputs: Inputs
}
export type Agent = { id: 'codex' | 'claude'; available: boolean }
export type Message = { role: 'user' | 'assistant'; content: string }
export type Reply = { reply: string } & (
  | { action: 'none' | 'pause' | 'play' }
  | { action: 'seek'; frame: number }
  | { action: 'edit'; inputs: Inputs }
)
declare global {
  interface Window {
    studio: {
      projects(): Promise<Project[]>
      agents(): Promise<Agent[]>
      validate(example: string, inputs?: Inputs): Promise<Spec>
      save(example: string, inputs: Inputs): Promise<string | null>
      snapshot(frame: number, bytes: Uint8Array): Promise<string | null>
      ask(request: {
        example: string
        provider: string
        message: string
        history: Message[]
        inputs: Inputs
        frame: number
      }): Promise<Reply>
      cancel(): Promise<void>
      importPair(example: string): Promise<Project | null>
    }
  }
}
