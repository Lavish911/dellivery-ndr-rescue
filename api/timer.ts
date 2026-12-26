import { QueueClient } from '@vercel/queue'
import { z } from 'zod'
import { runtime } from '../server/routes.ts'
import { wakeChat } from '../server/timers.ts'

const queue = new QueueClient()
export default queue.handleNodeCallback(
  async (message) => {
    const { id } = z.object({ id: z.uuid() }).parse(message)
    await wakeChat(runtime(), id)
  },
  { retry: (_, meta) => (meta.deliveryCount >= 5 ? { acknowledge: true } : { afterSeconds: 60 }) },
)
