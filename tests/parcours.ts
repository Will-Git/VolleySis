// Parcours complet dans un vrai navigateur : npm run build && npm run test:parcours -- video.mp4 [dossier de captures]
import assert from 'node:assert/strict'
import { copyFile, link, mkdtemp, rm, stat } from 'node:fs/promises'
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
  // Le 401 qui déclenche la demande de code est attendu.
  p.on('console', (m) => m.type() === 'error' && !m.text().includes('401') && erreurs.push(m.text()))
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
  await p.getByText('Choisir les vidéos').waitFor()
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

  // Changement de joueuse : la composition met les autres sur le banc
  await p.getByRole('button', { name: 'Composition' }).click()
  for (const n of ['Sacha', 'Camille']) await p.locator('dialog .maillots').getByText(n).click()
  await p.getByRole('button', { name: 'Valider (2)' }).click()
  assert.equal(await p.locator('.saisie .banc').innerText(), '12\nCharlie')
  await p.keyboard.type('7c12')
  await p.getByText('12 Charlie', { exact: true }).last().waitFor()
  await p.getByText('entre pour 7 Sacha').waitFor()
  assert.equal(await p.locator('.saisie .banc').innerText(), '7\nSacha')
  await photo(p, '2-changement')

  // La lecture se met en pause pendant la saisie puis reprend
  await p.keyboard.press('Space')
  await p.waitForFunction(() => !document.querySelector('video')!.paused)
  await p.keyboard.type('7')
  assert(await p.evaluate(() => document.querySelector('video')!.paused))
  await p.keyboard.press('Escape')
  await p.waitForFunction(() => !document.querySelector('video')!.paused)

  // Adversaire : numéro inconnu, trajectoire, type de frappe
  await aller(p, 50)
  await p.keyboard.type('e8')
  await pointer(p, 8, 7.5)
  await pointer(p, 1.5, 15.5)
  assert.equal(await p.getByRole('button', { name: 'Attaque A' }).getAttribute('aria-pressed'), 'true')
  await p.getByRole('button', { name: 'Forte' }).click()
  await photo(p, '2-saisie-adversaire')
  await p.keyboard.type('4')
  await p.getByText('Adv. 8', { exact: true }).waitFor()
  await p.getByText(/Attaque : point, 4 → 5/).waitFor({ timeout: 5000 })
  assert.equal(await p.locator('.scores b').innerText(), '1–2')
  await photo(p, '3-saisie')

  // Un clic depuis la ligne de fond adverse note un service
  await aller(p, 56)
  await pointer(p, 2, -1)
  await pointer(p, 7, 15)
  assert.equal(await p.getByRole('button', { name: 'Service S' }).getAttribute('aria-pressed'), 'true')
  await p.keyboard.type('2')
  await p.getByText(/Service : facile, 1 → 1/).waitFor()

  // Une deuxième vidéo, pour le set 2 : le set suit la vidéo, et une action rouvre la bonne
  const suite = path.join(dossier, 'Match set 2.mp4')
  await link(video, suite).catch(() => copyFile(video, suite))
  await p.getByRole('button', { name: '+ Vidéo' }).click()
  await p.locator('.colonne-video input[type=file]').setInputFiles(suite)
  await p.getByRole('button', { name: 'Set 2', exact: true }).waitFor()
  await p.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2)
  await aller(p, 20)
  await p.keyboard.type('e12a4')
  await p.getByRole('button', { name: /0:20.*12 Charlie Attaque/ }).click()
  assert.deepEqual(await p.locator('.scores b').allInnerTexts(), ['1–2', '1–0'])
  await photo(p, '3-deux-videos')
  await p.getByRole('button', { name: 'Set 1', exact: true }).click()
  await p.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2)
  await p.getByRole('button', { name: /0:20.*12 Charlie Attaque/ }).click()
  await p.waitForFunction(() => document.querySelector('.onglets-videos [aria-pressed=true]')?.textContent === 'Set 2' && Math.abs((document.querySelector('video')?.currentTime ?? 0) - 17.5) < 1.5)
  await p.getByRole('button', { name: 'Garder en extrait' }).last().click()
  await p.keyboard.type('e')

  // Saisie de l'adversaire, l'écran le plus chargé : tout reste visible sur iPad et sur un petit portable
  await p.keyboard.type('8a')
  for (const [l, h] of [[1180, 820], [1024, 768], [1280, 650], [820, 1180]]) {
    await p.setViewportSize({ width: l, height: h })
    await p.waitForTimeout(80)
    const [haut, visible, video] = await p.locator('.colonne-video').evaluate((e) => [e.scrollHeight, e.clientHeight, e.querySelector('video')!.clientHeight])
    await photo(p, `saisie-${l}x${h}`)
    if ((await p.locator('.barre-match').evaluate((e) => e.clientHeight)) > 70) debordements.push(`${l}x${h} barre sur deux lignes`)
    if (haut > visible + 2) debordements.push(`${l}x${h} saisie : ${haut} dans ${visible}, vidéo ${video}`)
  }
  await p.keyboard.press('Escape')
  await p.setViewportSize({ width: 1440, height: 900 })

  // Un chiffre des statistiques rejoue le bon passage
  await p.getByRole('button', { name: 'Mon équipe' }).click()
  await p.getByRole('button', { name: /7 Sacha, attaque : point/ }).click()
  await p.waitForFunction(() => Math.abs(document.querySelector('video')!.currentTime - 7.5) < 1.5)
  await p.getByRole('button', { name: 'Ajouter aux extraits' }).click()
  await p.getByRole('button', { name: 'Adversaire' }).click()
  await p.locator('.fleche.cliquable').first().dispatchEvent('click')
  await p.waitForFunction(() => document.querySelector('video')!.currentTime > 45)
  assert(Math.abs((await instant(p)) - 47.5) < 1.5)
  await p.getByRole('button', { name: 'Ajouter aux extraits' }).click()
  await photo(p, '4-adversaire')

  // Montage téléchargé
  await p.getByRole('button', { name: /^Extraits/ }).click()
  const [fichier] = await Promise.all([p.waitForEvent('download', { timeout: 60_000 }), p.getByRole('button', { name: 'Télécharger en un seul montage' }).click()])
  assert((await stat(await fichier.path())).size > 100_000)

  // Publication pour les joueuses, avec un code
  await p.getByRole('button', { name: 'Publier pour les joueuses' }).click()
  await p.getByText('Match publié pour les joueuses.').waitFor({ timeout: 60_000 })
  await p.getByLabel('Code d’accès').fill('smash')
  await p.getByRole('button', { name: 'Enregistrer le code' }).click()
  await p.getByRole('button', { name: 'Enregistrer le code' }).waitFor({ state: 'detached' })
  await photo(p, '5-extraits')
  const lien = await p.locator('.lien-equipe a').getAttribute('href')
  // Lien vers ce match seul, statistiques seules et sans les noms
  await p.getByRole('button', { name: 'Lien vers ce match seul' }).click()
  await p.getByLabel('Statistiques seules').check()
  await p.getByLabel('Afficher les noms des joueuses').uncheck()
  await p.getByRole('button', { name: 'Créer le lien' }).click()
  await p.getByText('Lien créé.').waitFor()
  const lienSeul = await p.locator('.liens a').first().getAttribute('href')

  // Vue d'une joueuse sur son téléphone, sans compte
  const q = await ouvrir(390, 780)
  await q.goto(lien!)
  await q.getByLabel('Code de l’équipe').fill('smash')
  await q.getByRole('button', { name: 'Ouvrir' }).click()
  await q.locator('.feuille').first().waitFor()
  assert.equal(await q.locator('video').count(), 0)
  assert(!(await q.locator('body').innerText()).includes('Adv. 8'))
  await photo(q, '6-joueuses-equipe')
  await q.getByLabel('Sélection').selectOption('7 Sacha')
  await q.locator('.fiche').getByText('Attaque').waitFor()
  await photo(q, '6-joueuses-stats')
  await q.getByRole('button', { name: 'Extraits (1)' }).click()
  await q.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2)
  assert((await q.evaluate(() => document.querySelector('video')!.duration)) > 7)
  await photo(q, '6-joueuses-extraits')
  for (const [l, h] of [[390, 780], [820, 1180], [1180, 820], [1440, 900]]) {
    await q.setViewportSize({ width: l, height: h })
    await q.waitForTimeout(80)
    await photo(q, `joueuse-${l}x${h}`)
    if (await q.evaluate(() => document.documentElement.scrollHeight > innerHeight + 2 || document.documentElement.scrollWidth > innerWidth + 2)) debordements.push(`${l}x${h} joueuse`)
  }
  // Le choix est retenu sur l'appareil
  await q.reload()
  await q.locator('.fiche').waitFor()
  const s = await ouvrir()
  await s.goto(lienSeul!)
  await s.locator('.feuille').first().waitFor()
  assert(!(await s.locator('body').innerText()).includes('Sacha'))
  assert.equal(await s.locator('video').count(), 0)
  assert.equal(await s.locator('.chiffre').count(), 0)

  // Match d'exemple, pour les captures d'un match complet
  await p.goto(`${adresse}/#/`)
  await p.getByRole('button', { name: 'Voir un match d’exemple' }).click()
  await p.getByRole('button', { name: 'Mon équipe' }).click()
  await photo(p, '7-exemple-equipe')
  await p.getByRole('button', { name: 'Adversaire' }).click()
  await photo(p, '8-exemple-adversaire')
  // Une joueuse voit tous ses gestes d'un match complet sans faire défiler son téléphone
  await p.getByRole('button', { name: /^Extraits/ }).click()
  await p.getByRole('button', { name: 'Publier pour les joueuses' }).click()
  await p.getByText('Match publié pour les joueuses.').waitFor()
  await q.goto((await p.locator('.lien-equipe a').getAttribute('href'))!)
  await q.setViewportSize({ width: 390, height: 780 })
  await q.getByLabel('Sélection').selectOption('7 Sacha')
  await photo(q, '6-joueuses-fiche')
  const [contenu, place] = await q.locator('.fiche').evaluate((e) => [e.scrollHeight, e.clientHeight])
  if (contenu > place + 2) debordements.push(`fiche sur téléphone : ${contenu} dans ${place}`)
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
