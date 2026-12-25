// Complete walkthrough in a real browser: npm run build && npm run test:walkthrough -- video.mp4 [screenshot folder]
import assert from 'node:assert/strict'
import { copyFile, link, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium, type Page } from 'playwright'
import { createApp } from '../server/app.ts'

const [video, screenshots] = process.argv.slice(2)
assert(video, 'Give a video of at least one minute.')

const folder = await mkdtemp(path.join(tmpdir(), 'volleysis-'))
const { app, accounts } = await createApp({ folder })
const server = app.listen(0)
const address = `http://localhost:${(server.address() as AddressInfo).port}`
const browser = await chromium.launch({ executablePath: process.env.CHROME })
const errors: string[] = []
const overflows: string[] = []

async function open(width = 1440, height = 900): Promise<Page> {
  const context = await browser.newContext({ viewport: { width, height }, locale: 'en-GB', acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] })
  // The native picker cannot be driven: the application falls back to a file input.
  await context.addInitScript(() => delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker)
  const p = await context.newPage()
  p.setDefaultTimeout(10_000)
  p.on('pageerror', (e) => errors.push(e.message))
  // The 401 that triggers the code request is expected.
  p.on('console', (m) => m.type() === 'error' && !m.text().includes('401') && errors.push(m.text()))
  return p
}
const shoot = (p: Page, name: string) => screenshots && p.screenshot({ path: path.join(screenshots, `${name}.png`) })
const videoTime = (p: Page) => p.evaluate(() => document.querySelector('video')!.currentTime)
const videoReady = (p: Page) => p.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2)
const seek = async (p: Page, t: number) => {
  await p.evaluate((x) => {
    const v = document.querySelector('video')!
    v.pause()
    v.currentTime = x
  }, t)
  await p.waitForFunction(() => !document.querySelector('video')!.seeking)
}
/** Clicks a position of the entry court, in metres. */
const clickCourt = async (p: Page, x: number, y: number) => {
  const [cx, cy] = await p.locator('.entry-court .surface').evaluate((el, [x, y]) => {
    const r = new DOMPoint(x, y).matrixTransform((el as SVGRectElement).getScreenCTM()!)
    return [r.x, r.y]
  }, [x, y])
  await p.mouse.click(cx, cy)
}
/** Numbers offered for the next action. */
const jerseys = (p: Page) => p.locator('.entry .jerseys b').allInnerTexts()

try {
  const p = await open()
  await p.goto(`${address}/#/invitation/${await accounts.invite({ admin: true })}`)
  await p.getByLabel('Username').fill('Test')
  await p.getByLabel('Password').fill('test password')
  await p.getByRole('button', { name: 'Create my account' }).click()

  // Create a match
  await p.getByRole('button', { name: 'New match' }).click()
  await p.getByLabel('My team').fill('Home Club')
  await p.getByLabel('Opponent').fill('Visitors')
  for (const [i, n, name, position] of [[1, 7, 'Sacha', 'Outside hitter'], [2, 12, 'Charlie', 'Middle blocker'], [3, 1, 'Camille', 'Setter']] as const) {
    await p.getByLabel(`Number, row ${i}`).fill(String(n))
    await p.getByLabel(`Name, row ${i}`).fill(name)
    await p.getByLabel(`Position, row ${i}`).selectOption(position)
  }
  await shoot(p, '1-new-match')
  await p.getByRole('button', { name: 'Save' }).click()

  // Record with the keyboard
  await p.getByText('Choose the videos').waitFor()
  await p.locator('.video-column input[type=file]').setInputFiles(video)
  await videoReady(p)
  await seek(p, 10)
  await p.keyboard.type('7a4')
  await seek(p, 25)
  await p.keyboard.type('12s1')
  await seek(p, 38)
  await p.keyboard.type('1p')
  await p.locator('.entry-court .zone').nth(3).click()
  await p.keyboard.type('4')
  await p.locator('.list li').nth(2).waitFor()
  assert.equal(await p.locator('.scores b').innerText(), '1–1')

  // The lineup leaves the substitutes out of the list; a substitution swaps them
  assert.deepEqual(await jerseys(p), ['7', '12', '1'])
  await p.getByRole('button', { name: 'Choose the lineup' }).click()
  for (const n of ['Sacha', 'Camille']) await p.locator('dialog .jerseys').getByText(n).click()
  await p.getByRole('button', { name: 'Opposing setter in position 1' }).click()
  await p.getByLabel('First serve').getByRole('button', { name: 'Visitors' }).click()
  await p.getByRole('button', { name: 'Confirm (2)' }).click()
  // One point each: the opponents lost their serve, then won ours
  assert.equal(await p.locator('.formation').innerText(), '–\nP6')
  assert.deepEqual(await jerseys(p), ['7', '1'])
  await p.keyboard.type('12')
  await p.getByText('Number 12 is on the bench.').waitFor()
  await p.keyboard.press('Escape')
  await p.keyboard.type('7c')
  assert.deepEqual(await jerseys(p), ['7', '12'])
  await shoot(p, '2-substitution')
  await p.keyboard.type('12')
  await p.getByText('comes in for 7 Sacha').waitFor()
  assert.deepEqual(await jerseys(p), ['12', '1'])
  // Before the substitution, the list shows who was playing at that time
  await seek(p, 30)
  await p.waitForFunction(() => document.querySelector('.entry .jerseys b')?.textContent === '7')
  await seek(p, 38)
  await p.waitForFunction(() => document.querySelector('.entry .jerseys b')?.textContent === '12')

  // The video pauses during an entry, then resumes
  await p.keyboard.press('Space')
  await p.waitForFunction(() => !document.querySelector('video')!.paused)
  await p.keyboard.type('1')
  assert(await p.evaluate(() => document.querySelector('video')!.paused))
  await p.keyboard.press('Escape')
  await p.waitForFunction(() => !document.querySelector('video')!.paused)

  // Opponent: unknown number, path, type of hit
  await seek(p, 50)
  await p.keyboard.type('e8')
  await clickCourt(p, 8, 7.5)
  await clickCourt(p, 1.5, 15.5)
  assert.equal(await p.getByRole('button', { name: 'Attack A' }).getAttribute('aria-pressed'), 'true')
  await p.getByRole('button', { name: 'Hard' }).click()
  await shoot(p, '2-opponent-entry')
  await p.keyboard.type('4')
  await p.getByText('Opp. 8', { exact: true }).waitFor()
  await p.getByText(/Attack: kill, 4 → 5/).waitFor()
  assert.equal(await p.locator('.scores b').innerText(), '1–2')
  await shoot(p, '3-entry')

  // A click from the opponent's end line records a serve
  await seek(p, 56)
  await clickCourt(p, 2, -1)
  await clickCourt(p, 7, 15)
  assert.equal(await p.getByRole('button', { name: 'Serve S' }).getAttribute('aria-pressed'), 'true')
  await p.keyboard.type('2')
  await p.getByText(/Serve: easy, 1 → 1/).waitFor()

  // A second video, for set 2: the set follows the video, and an action reopens the right one
  const second = path.join(folder, 'Match set 2.mp4')
  await link(video, second).catch(() => copyFile(video, second))
  await p.getByRole('button', { name: '+ Video' }).click()
  await p.locator('.video-column input[type=file]').setInputFiles(second)
  await p.getByRole('button', { name: 'Set 2', exact: true }).waitFor()
  await videoReady(p)
  await seek(p, 20)
  await p.keyboard.type('e7a4')
  await p.getByRole('button', { name: /0:20.*7 Sacha Attack/ }).click()
  assert.deepEqual(await p.locator('.scores b').allInnerTexts(), ['1–2', '1–0'])
  await shoot(p, '3-two-videos')
  await p.getByRole('button', { name: 'Set 1', exact: true }).click()
  await videoReady(p)
  await p.getByRole('button', { name: /0:20.*7 Sacha Attack/ }).click()
  await p.waitForFunction(() => document.querySelector('.video-tabs [aria-pressed=true]')?.textContent === 'Set 2' && Math.abs((document.querySelector('video')?.currentTime ?? 0) - 17.5) < 1.5)
  await p.getByRole('button', { name: 'Keep as a clip' }).last().click()
  await p.keyboard.type('e')

  // Opponent entry is the busiest screen: everything stays visible on an iPad and a small laptop
  await p.keyboard.type('8a')
  for (const [w, h] of [[1180, 820], [1024, 768], [1280, 650], [820, 1180]]) {
    await p.setViewportSize({ width: w, height: h })
    await p.waitForTimeout(80)
    const [needed, visible] = await p.locator('.video-column').evaluate((e) => [e.scrollHeight, e.clientHeight])
    await shoot(p, `entry-${w}x${h}`)
    if ((await p.locator('.match-bar').evaluate((e) => e.clientHeight)) > 70) overflows.push(`${w}x${h} bar on two lines`)
    if (needed > visible + 2) overflows.push(`${w}x${h} entry: ${needed} in ${visible}`)
  }
  await p.keyboard.press('Escape')
  await p.setViewportSize({ width: 1440, height: 900 })

  // A figure of the statistics plays the right passages
  await p.getByRole('button', { name: 'My team' }).click()
  await p.getByRole('button', { name: /7 Sacha, attack: kill/ }).click()
  await p.waitForFunction(() => Math.abs(document.querySelector('video')!.currentTime - 7.5) < 1.5)
  await p.getByRole('button', { name: 'Add to the clips' }).click()
  await p.getByRole('button', { name: 'Opponent' }).click()
  await p.getByRole('button', { name: 'Rotations' }).click()
  await p.getByRole('button', { name: '1, P1, points lost' }).waitFor()
  await p.getByRole('button', { name: 'Attacks' }).click()
  await p.locator('.arrow.clickable').first().dispatchEvent('click')
  await p.waitForFunction(() => document.querySelector('video')!.currentTime > 45)
  assert(Math.abs((await videoTime(p)) - 47.5) < 1.5)
  await p.getByRole('button', { name: 'Add to the clips' }).click()
  await shoot(p, '4-opponent')

  // The match for DataVolley
  await p.locator('.match-bar summary').click()
  const [dvw] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export for DataVolley' }).click()])
  assert(dvw.suggestedFilename().endsWith('Home Club - Visitors.dvw'))
  assert.match(await readFile(await dvw.path(), 'latin1'), /\*07AO#;[^]*a08AO#~~~45/)
  await p.locator('.match-bar summary').click()

  // Montage from two videos
  await p.getByRole('button', { name: /^Clips/ }).click()
  const [file] = await Promise.all([p.waitForEvent('download', { timeout: 60_000 }), p.getByRole('button', { name: 'Download as a single montage' }).click()])
  assert((await stat(await file.path())).size > 100_000)

  // Publish for the players, with a code
  await p.getByRole('button', { name: 'Publish for the players' }).click()
  await p.getByText('Match published for the players.').waitFor({ timeout: 60_000 })
  await p.getByLabel('Access code').fill('smash')
  await p.getByRole('button', { name: 'Save the code' }).click()
  await p.getByRole('button', { name: 'Save the code' }).waitFor({ state: 'detached' })
  await shoot(p, '5-clips')
  const teamLink = await p.locator('.team-link a').getAttribute('href')
  // Link to this match only, statistics only and without names
  await p.getByRole('button', { name: 'Link to this match only' }).click()
  await p.getByLabel('Statistics only').check()
  await p.getByLabel('Show the players’ names').uncheck()
  await p.getByRole('button', { name: 'Create the link' }).click()
  await p.getByText('Link created.').waitFor()
  const matchLink = await p.locator('.links a').first().getAttribute('href')

  // What a player sees on her phone, without an account
  const q = await open(390, 780)
  await q.goto(teamLink!)
  await q.getByLabel('Team code').fill('smash')
  await q.getByRole('button', { name: 'Open' }).click()
  await q.locator('.sheet').first().waitFor()
  assert.equal(await q.locator('video').count(), 0)
  assert(!(await q.locator('body').innerText()).includes('Opp. 8'))
  await shoot(q, '6-players-team')
  await q.getByLabel('Selection').selectOption('7 Sacha')
  await q.locator('.player-sheet').getByText('Attack').waitFor()
  assert.equal(await q.locator('.player-sheet .indicator b').first().innerText(), '+100 %')
  await shoot(q, '6-players-stats')
  await q.getByRole('button', { name: 'Clips (2)' }).click()
  await videoReady(q)
  assert((await q.evaluate(() => document.querySelector('video')!.duration)) > 7)
  await shoot(q, '6-players-clips')
  for (const [w, h] of [[390, 780], [820, 1180], [1180, 820], [1440, 900]]) {
    await q.setViewportSize({ width: w, height: h })
    await q.waitForTimeout(80)
    await shoot(q, `player-${w}x${h}`)
    if (await q.evaluate(() => document.documentElement.scrollHeight > innerHeight + 2 || document.documentElement.scrollWidth > innerWidth + 2)) overflows.push(`${w}x${h} player`)
  }
  // The choice is remembered on the device
  await q.reload()
  await q.locator('.player-sheet').waitFor()
  const s = await open()
  await s.goto(matchLink!)
  await s.locator('.sheet').first().waitFor()
  assert(!(await s.locator('body').innerText()).includes('Sacha'))
  assert.equal(await s.locator('video').count(), 0)
  assert.equal(await s.locator('.figure').count(), 0)

  // A player reads all her skills of a complete match without scrolling her phone
  await p.goto(`${address}/#/`)
  await p.getByRole('button', { name: 'See a sample match' }).click()
  await p.getByRole('button', { name: /^Clips/ }).click()
  await p.getByRole('button', { name: 'Publish for the players' }).click()
  await p.getByText('Match published for the players.').waitFor()
  await q.goto((await p.locator('.team-link a').getAttribute('href'))!)
  await q.setViewportSize({ width: 390, height: 780 })
  for (const l of ['en', 'fr']) {
    await q.locator('footer select').selectOption(l)
    await q.locator(`html[lang=${l}] .selection select`).selectOption('7 Sacha')
    await q.locator('.player-sheet').waitFor()
    await shoot(q, `6-players-sheet-${l}`)
    const [needed, visible] = await q.locator('.player-sheet').evaluate((e) => [e.scrollHeight, e.clientHeight])
    if (needed > visible + 2) overflows.push(`player sheet on a phone, ${l}: ${needed} in ${visible}`)
  }

  // Every tab fits in the window in both languages, from an upright iPad to a large screen
  const matchUrl = p.url()
  for (const l of ['en', 'fr']) {
    await p.goto(`${address}/#/`)
    await p.locator('footer select').selectOption(l)
    await p.locator(`html[lang=${l}] .matches li`).nth(1).waitFor()
    await shoot(p, `7-home-${l}`)
    await p.goto(matchUrl)
    for (const [w, h] of [[1440, 900], [820, 1180], [1180, 820], [1024, 768], [1280, 650], [1920, 970], [390, 780]]) {
      await p.setViewportSize({ width: w, height: h })
      for (const [i, tab] of [[0, 'entry'], [1, 'stats'], [1, 'rotations'], [2, 'opponent'], [2, 'opponent-rotations'], [3, 'clips']] as const) {
        await p.locator('nav button').nth(i).click()
        if (tab.endsWith('rotations')) await p.getByRole('button', { name: 'Rotations' }).click()
        await p.waitForTimeout(80)
        const out = await p.evaluate(() => {
          const l = [document.documentElement, ...(innerWidth > 620 ? document.querySelectorAll('.fit') : [])].filter(
            (e) => e.clientHeight && (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2),
          )
          const bar = document.querySelector('.match-bar')!.clientHeight
          return [
            ...l.map((e) => `${e.className || 'page'} ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`),
            ...(innerWidth > 620 && bar > 70 ? [`bar ${bar}`] : []),
          ]
        })
        await shoot(p, `screen-${l}-${w}x${h}-${tab}`)
        if (out.length) overflows.push(`${l} ${w}x${h} ${tab}: ${out.join(', ')}`)
      }
    }
    await p.setViewportSize({ width: 1440, height: 900 })
  }
  assert.deepEqual(overflows, [])
  assert.deepEqual(errors, [])
  console.log('Walkthrough complete.')
} finally {
  await browser.close()
  server.close()
  await rm(folder, { recursive: true, force: true })
}
