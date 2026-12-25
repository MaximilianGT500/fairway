import type { MachineSource } from '../machine.ts'
import { wave } from './world.ts'

const GIGABYTE = 1024 ** 3
const TOTAL = 8 * GIGABYTE

export const demoCpu = (at: number) => 0.05 + 0.24 * wave(at) + 0.05 * Math.sin(at / 47) ** 2 + 0.04 * Math.random()
export const demoMemory = (at: number) => 0.46 + 0.05 * wave(at) + 0.01 * Math.sin(at / 600)
export const demoFlow = (at: number) => 90_000 * wave(at) * (0.7 + 0.6 * Math.random())

export function demoSource(): MachineSource {
  let last = Date.now() / 1000
  let busy = 0
  let whole = 0
  let received = 0
  let sent = 0
  return {
    read() {
      const at = Date.now() / 1000
      const seconds = Math.max(0, Math.min(10, at - last))
      last = at
      whole += seconds * 400
      busy += seconds * 400 * demoCpu(at)
      received += seconds * demoFlow(at)
      sent += seconds * demoFlow(at) * 6
      return {
        stat: `cpu ${Math.round(busy)} 0 0 ${Math.round(whole - busy)} 0 0 0 0`,
        memory: `MemTotal: ${TOTAL / 1024} kB\nMemAvailable: ${Math.round((TOTAL * (1 - demoMemory(at))) / 1024)} kB\nSwapTotal: ${GIGABYTE / 1024} kB\nSwapFree: ${Math.round(GIGABYTE / 1024 / 1.04)} kB`,
        traffic: `  eth0: ${Math.round(received)} 0 0 0 0 0 0 0 ${Math.round(sent)} 0 0 0 0 0 0 0`,
        load: `${(demoCpu(at) * 4).toFixed(2)} 0.4 0.3 1/212 4711`,
        uptime: `${Math.round(at % 86400) + 41 * 86400} 0`,
      }
    },
    disk: () => Promise.resolve({ used: 61 * GIGABYTE, total: 160 * GIGABYTE }),
    heat: () => 47,
  }
}
