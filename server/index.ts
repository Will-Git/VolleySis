import { creerApplication } from './application.ts'

const port = Number(process.env.PORT ?? 3000)
const adresse = process.env.VOLLEYSIS_ADRESSE ?? `http://localhost:${port}`
const { app, comptes, nettoyer } = await creerApplication({ dossier: process.env.VOLLEYSIS_DONNEES ?? 'donnees' })

await nettoyer()
setInterval(() => nettoyer().catch((e) => console.error('Nettoyage impossible :', e)), 3600_000).unref()

const serveur = app.listen(port, process.env.HOTE ?? '0.0.0.0', async () => {
  console.log(`VolleySis écoute sur le port ${port}`)
  if (await comptes.vide())
    console.log(`Crée le premier compte, administrateur, avec ce lien :\n${adresse}/#/invitation/${await comptes.inviter({ admin: true })}`)
})
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => serveur.close(() => process.exit(0)))
