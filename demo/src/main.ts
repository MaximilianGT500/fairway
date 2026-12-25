import './globals.ts'
import '../../web/src/app.css'
import { createHashHistory } from '@tanstack/react-router'
import { router } from '../../web/src/router.tsx'
import { open } from './backend.ts'

router.update({ ...router.options, history: createHashHistory() } as Parameters<typeof router.update>[0])
void open().then(() => import('../../web/src/main.tsx'))
