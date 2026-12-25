import type { Live } from '@shared/types.ts'
import { notify } from '../ui/overlay.tsx'
import { decimal } from './format.ts'

export const liveText = ({ ms, reloaded }: Live) =>
  ms === 0
    ? 'Am Proxy hat sich dadurch nichts geändert.'
    : reloaded
      ? `Nach ${decimal(ms)} ms live. Offene Verbindungen laufen weiter.`
      : `Nach ${decimal(ms)} ms live, ohne Neustart.`

export const announce = (title: string, live: Live) => notify(title, liveText(live))
