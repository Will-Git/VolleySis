// Parcours complet dans un vrai navigateur : npm run build && npm run test:parcours -- video.mp4 [dossier de captures]
import assert from 'node:assert/strict'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium, type Page } from 'playwright'
import { creerApplication } from '../server/application.ts'

const [video, captures] = process.argv.slice(2)
assert(video, 'Indique une vidéo d’au moins une minute.')

const dossier = await mkdtemp(path.join(tmpdir(), 'volleysis-'))
const { app, comptes } = await creerApplication({ dossier })
const serveur = app.listen(0)
const adresse = `http://localhost:${(serveur.address() as AddressInfo).port}`
const navigateur = await chromium.launch({ executablePath: process.env.CHROME })
const erreurs: string[] = []
const debordements: string[] = []

async function ouvrir(largeur = 1440, hauteur = 900): Promise<Page> {
  const contexte = await navigateur.newContext({ viewport: { width: largeur, height: hauteur }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] })
  // Le sélecteur natif n'est pas pilotable : l'application se rabat sur un champ fichier.
  await contexte.addInitScript(() => delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker)
  const p = await contexte.newPage()
  p.setDefaultTimeout(10_000)
  p.on('pageerror', (e) => erreurs.push(e.message))
  p.on('console', (m) => m.type() === 'error' && erreurs.push(m.text()))
  return p
}
const photo = (p: Page, nom: string) => captures && p.screenshot({ path: path.join(captures, `${nom}.png`) })
const instant = (p: Page) => p.evaluate(() => document.querySelector('video')!.currentTime)
const aller = async (p: Page, t: number) => {
  await p.evaluate((x) => {
    const v = document.querySelector('video')!
    v.pause()
    v.currentTime = x
  }, t)
  await p.waitForFunction(() => !document.querySelector('video')!.seeking)
}
/** Clique une position du terrain de saisie, en mètres. */
const pointer = async (p: Page, x: number, y: number) => {
  const [cx, cy] = await p.locator('.terrain-saisie .surface').evaluate((el, [x, y]) => {
    const r = new DOMPoint(x, y).matrixTransform((el as SVGRectElement).getScreenCTM()!)
    return [r.x, r.y]
  }, [x, y])
  await p.mouse.click(cx, cy)
}

try {
  const p = await ouvrir()
  await p.goto(`${adresse}/#/invitation/${await comptes.inviter({ admin: true })}`)
  await p.getByLabel('Identifiant').fill('Test')
  await p.getByLabel('Mot de passe').fill('mot de passe test')
  await p.getByRole('button', { name: 'Créer mon compte' }).click()

  // Création du match
  await p.getByRole('button', { name: 'Nouveau match' }).click()
  await p.getByLabel('Mon équipe').fill('Mon Club')
  await p.getByLabel('Adversaire').fill('Visiteuses')
  for (const [i, n, nom, poste] of [[1, 7, 'Sacha', 'Ailière'], [2, 12, 'Charlie', 'Centrale'], [3, 1, 'Camille', 'Passeuse']] as const) {
    await p.getByLabel(`Numéro, ligne ${i}`).fill(String(n))
    await p.getByLabel(`Nom, ligne ${i}`).fill(nom)
    await p.getByLabel(`Poste, ligne ${i}`).selectOption(poste)
  }
  await photo(p, '1-nouveau-match')
  await p.getByRole('button', { name: 'Enregistrer' }).click()

  // Saisie au clavier
  await p.getByText('Choisir une vidéo').waitFor()
  await p.locator('.colonne-video input[type=file]').setInputFiles(video)
  await p.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2)
  await aller(p, 10)
  await p.keyboard.type('7a4')
  await aller(p, 25)
  await p.keyboard.type('12s1')
  await aller(p, 38)
  await p.keyboard.type('1p')
  await p.locator('.terrain-saisie .zone').nth(3).click()
  await p.keyboard.type('4')
  await p.locator('.liste li').nth(2).waitFor()
  assert.equal(await p.locator('.scores b').innerText(), '1–1')

  // La lecture se met en pause pendant la saisie puis reprend
  await p.keyboard.press('Space')
  await p.waitForFunction(() => !document.querySelector('video')!.paused)
  await p.keyboard.type('7')
  assert(await p.evaluate(() => document.querySelector('video')!.paused))
  await p.keyboard.press('Escape')
  await p.waitForFunction(() => !document.querySelector('video')!.paused)

  // Adversaire : numéro inconnu, trajectoire, type de frappe
  await aller(p, 50)
  await p.keyboard.type('e8a')
  await pointer(p, 8, 7.5)
  await pointer(p, 1.5, 15.5)
  await p.getByRole('button', { name: 'Forte' }).click()
  await photo(p, '2-saisie-adversaire')
  await p.keyboard.type('4')
  await p.getByText('Adv. 8', { exact: true }).waitFor()
  await p.getByText(/Attaque : point, 4 → 5/).waitFor({ timeout: 5000 })
  assert.equal(await p.locator('.scores b').innerText(), '1–2')
  await photo(p, '3-saisie')

  // Saisie de l'adversaire, l'écran le plus chargé : tout reste visible sur iPad et sur un petit portable
  await p.keyboard.type('8a')
  for (const [l, h] of [[1180, 820], [1024, 768], [1280, 650], [820, 1180]]) {
    await p.setViewportSize({ width: l, height: h })
    await p.waitForTimeout(80)
    const [haut, visible, video] = await p.locator('.colonne-video').evaluate((e) => [e.scrollHeight, e.clientHeight, e.querySelector('video')!.clientHeight])
    await photo(p, `saisie-${l}x${h}`)
    if (haut > visible + 2) debordements.push(`${l}x${h} saisie : ${haut} dans ${visible}, vidéo ${video}`)
  }
  await p.keyboard.press('Escape')
  await p.setViewportSize({ width: 1440, height: 900 })

  // Un chiffre des statistiques rejoue le bon passage
  await p.getByRole('button', { name: 'Mon équipe' }).click()
  await p.getByRole('button', { name: /7 Sacha, attaque : point/ }).click()
  await p.waitForFunction(() => Math.abs(document.querySelector('video')!.currentTime - 6.5) < 1.5)
  await p.getByRole('button', { name: 'Ajouter aux extraits' }).click()
  await p.getByRole('button', { name: 'Adversaire' }).click()
  await p.locator('.fleche.cliquable').first().click({ force: true })
  await p.waitForFunction(() => document.querySelector('video')!.currentTime > 45)
  assert(Math.abs((await instant(p)) - 46.5) < 1.5)
  await p.getByRole('button', { name: 'Ajouter aux extraits' }).click()
  await photo(p, '4-adversaire')

  // Montage téléchargé
  await p.getByRole('button', { name: /^Extraits/ }).click()
  const [fichier] = await Promise.all([p.waitForEvent('download', { timeout: 60_000 }), p.getByRole('button', { name: 'Télécharger en un seul montage' }).click()])
  assert((await stat(await fichier.path())).size > 100_000)

  // Partage de l'équipe avec extrait, sans les noms
  await p.getByLabel(/Statistiques et 1 extrait/).check()
  await p.getByLabel('Afficher les noms des joueuses').uncheck()
  await p.getByRole('button', { name: 'Créer le lien' }).click()
  await p.getByText('Lien créé.').waitFor({ timeout: 60_000 })
  await photo(p, '5-extraits')
  const lien = await p.locator('.liens a').first().getAttribute('href')
  // Statistiques seules
  await p.getByLabel('Statistiques seules').check()
  await p.getByRole('button', { name: 'Créer le lien' }).click()
  await p.waitForFunction(() => document.querySelectorAll('.liens li').length === 2)
  const lienSeul = await p.locator('.liens a').first().getAttribute('href')

  // Vue publique, sans compte
  const q = await ouvrir()
  await q.goto(lien!)
  await q.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2)
  assert((await q.evaluate(() => document.querySelector('video')!.duration)) > 7)
  const texte = await q.locator('body').innerText()
  assert(!texte.includes('Sacha') && !texte.includes('Adv. 8'))
  await photo(q, '6-partage')
  const s = await ouvrir()
  await s.goto(lienSeul!)
  await s.locator('.feuille').waitFor()
  assert.equal(await s.locator('video').count(), 0)
  assert.equal(await s.locator('.chiffre').count(), 0)

  // Match d'exemple, pour les captures d'un match complet
  await p.goto(`${adresse}/#/`)
  await p.getByRole('button', { name: 'Voir un match d’exemple' }).click()
  await p.getByRole('button', { name: 'Mon équipe' }).click()
  await photo(p, '7-exemple-equipe')
  await p.getByRole('button', { name: 'Adversaire' }).click()
  await photo(p, '8-exemple-adversaire')
  // Chaque onglet tient dans la fenêtre, de l'iPad vertical au grand écran
  for (const [l, h] of [[820, 1180], [1180, 820], [1024, 768], [1280, 650], [1920, 970], [390, 780]]) {
    await p.setViewportSize({ width: l, height: h })
    for (const onglet of ['Saisie', 'Mon équipe', 'Adversaire', /^Extraits/]) {
      await p.getByRole('button', { name: onglet }).first().click()
      await p.waitForTimeout(80)
      const deborde = await p.evaluate(() => {
        const sortis = [document.documentElement, ...(innerWidth > 620 ? document.querySelectorAll('.ajuster') : [])].filter(
          (e) => e.clientHeight && (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2),
        )
        return sortis.map((e) => `${e.className || 'page'} ${e.scrollWidth}x${e.scrollHeight} dans ${e.clientWidth}x${e.clientHeight}`)
      })
      await photo(p, `ecran-${l}x${h}-${String(onglet).replace(/\W/g, '')}`)
      if (deborde.length) debordements.push(`${l}x${h} ${onglet} : ${deborde.join(', ')}`)
    }
  }
  assert.deepEqual(debordements, [])
  await p.setViewportSize({ width: 1440, height: 900 })
  await p.goto(`${adresse}/#/`)
  await p.locator('.matchs li').nth(1).waitFor()
  await photo(p, '9-accueil')

  assert.deepEqual(erreurs, [])
  console.log('Parcours complet réussi.')
} finally {
  await navigateur.close()
  serveur.close()
  await rm(dossier, { recursive: true, force: true })
}
