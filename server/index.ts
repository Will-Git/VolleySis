import { createApp } from './app.ts'

const port = Number(process.env.PORT ?? 3000)
const url = process.env.VOLLEYSIS_URL ?? `http://localhost:${port}`
const { app, accounts, cleanUp } = await createApp({ folder: process.env.VOLLEYSIS_DATA ?? 'data' })

await cleanUp()
setInterval(() => cleanUp().catch((e) => console.error('Clean-up failed:', e)), 3600_000).unref()

const server = app.listen(port, process.env.HOST ?? '0.0.0.0', async () => {
  console.log(`VolleySis is listening on port ${port}`)
  if (await accounts.isEmpty())
    console.log(`Create the first account, the administrator, with this link:\n${url}/#/invitation/${await accounts.invite({ admin: true })}`)
})
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => server.close(() => process.exit(0)))
