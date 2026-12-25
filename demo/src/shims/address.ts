import { z } from 'zod'
import { ImportError } from '../../../server/import/found.ts'

export const addressInput = z.object({ address: z.string() })

export const readAddress = () =>
  Promise.reject(new ImportError('Die Demo läuft nur in deinem Browser und erreicht keine Server. Nimm eine Datei', 'address'))
