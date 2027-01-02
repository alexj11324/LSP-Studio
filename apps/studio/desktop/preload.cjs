const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('__HF_CLI_TELEMETRY_DISABLED', true)
const call =
  (channel) =>
  (...args) =>
    ipcRenderer.invoke('studio:' + channel, ...args).then((result) => {
      if (result.error) throw Error(result.error)
      return result.value
    })
contextBridge.exposeInMainWorld('studio', {
  projects: call('projects'),
  agents: call('agents'),
  validate: call('validate'),
  save: call('save'),
  snapshot: call('snapshot'),
  importPair: call('import'),
  ask: call('ask'),
  cancel: call('cancel'),
})
