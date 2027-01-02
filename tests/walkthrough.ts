// Complete walkthrough in a real browser: npm run build && npm run test:walkthrough -- video.mp4 [screenshot folder]
import assert from 'node:assert/strict'
import { copyFile, link, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { chromium, type Page } from 'playwright'

const [video, screenshots] = process.argv.slice(2)
assert(video, 'Give a video of at least one minute.')

const folder = await mkdtemp(path.join(tmpdir(), 'volleysis-'))
// The only answer given to the page is its own file: everything else has to work without a network.
// People open it from the disk (file://), where Chrome refuses the private folder used below.
const address = 'http://localhost/volleysis.html'
const browser = await chromium.launchPersistentContext(path.join(folder, 'profile'), {
  executablePath: process.env.CHROME, viewport: { width: 1440, height: 900 }, locale: 'en-GB', acceptDownloads: true,
})
await browser.route('**/*', (r) => (r.request().url() === address ? r.fulfill({ path: 'dist/index.html' }) : r.abort()))
// The native pickers cannot be driven: a file input replaces the first one, a folder private to the browser the second one.
await browser.addInitScript(() => {
  delete (window as { showOpenFilePicker?: unknown }).showOpenFilePicker
  Object.assign(window, { showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('Volley', { create: true }) })
})
const errors: string[] = []
const overflows: string[] = []

async function open(): Promise<Page> {
  const p = await browser.newPage()
  p.setDefaultTimeout(10_000)
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  p.on('request', (q) => /^(https?|wss?):/.test(q.url()) && q.url().split('#')[0] !== address && errors.push(`request to ${q.url()}`))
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
  await p.goto(address)

  // Create a match
  await p.getByRole('button', { name: 'New match' }).click()
  await p.getByLabel('My team', { exact: true }).fill('Home Club')
  await p.getByLabel('Opponent', { exact: true }).fill('Visitors')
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
  // No result gives a point: the score stays out of the way until it is wanted
  assert.equal(await p.locator('.scores b').count(), 0)
  await p.keyboard.type('f')
  assert.equal(await p.locator('.list li').count(), 3)

  // The lineup leaves the substitutes out of the list; a substitution swaps them
  assert.deepEqual(await jerseys(p), ['7', '12', '1'])
  await p.getByRole('button', { name: 'Choose the lineup' }).click()
  for (const n of ['Sacha', 'Camille']) await p.locator('dialog .jerseys').getByText(n).click()
  await p.getByRole('button', { name: 'Confirm (2)' }).click()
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

  // The score, counted by hand
  await p.getByLabel('Keep the score by hand').check()
  await seek(p, 12)
  await p.keyboard.type('f')
  await seek(p, 27)
  await p.keyboard.type('v')
  await p.locator('.scores').getByText('1–1').waitFor()
  await seek(p, 28)
  await p.keyboard.type('v')
  await p.locator('.scores').getByText('1–2').waitFor()
  await p.keyboard.press('Control+z')
  await p.locator('.scores').getByText('1–1').waitFor()

  // The opponent is another analysis of the same match: nothing of ours is listed but the points
  const sides = p.getByRole('group', { name: 'Team analysed' })
  await sides.getByRole('button', { name: 'Opponent' }).click()
  await p.waitForFunction(() => document.querySelectorAll('.list li').length === 2)
  await p.getByRole('button', { name: 'Their rotation' }).click()
  await p.getByRole('button', { name: 'Opposing setter in position 1' }).click()
  await p.getByLabel('First serve').getByRole('button', { name: 'Visitors' }).click()
  await p.getByRole('button', { name: 'Confirm' }).click()
  // Unknown number, path, type of hit
  await seek(p, 50)
  // One point each: the opponents lost their serve, then won ours
  await p.waitForFunction(() => document.querySelector<HTMLElement>('.formation')?.innerText === '–\nP6')
  await p.keyboard.type('8')
  await clickCourt(p, 8, 7.5)
  await clickCourt(p, 1.5, 15.5)
  assert.equal(await p.getByRole('button', { name: 'Attack A' }).getAttribute('aria-pressed'), 'true')
  await p.getByRole('button', { name: 'Hard' }).click()
  await shoot(p, '2-opponent-entry')
  await p.keyboard.type('4')
  await p.getByText('Opp. 8', { exact: true }).waitFor()
  await p.getByText(/Attack: kill, 4 → 5/).waitFor()
  await seek(p, 51)
  await p.keyboard.type('v')
  assert.equal(await p.locator('.scores b').innerText(), '1–2')
  await shoot(p, '3-entry')

  // A click from the opponent's end line records a serve
  await seek(p, 56)
  await clickCourt(p, 2, -1)
  await clickCourt(p, 7, 15)
  assert.equal(await p.getByRole('button', { name: 'Serve S' }).getAttribute('aria-pressed'), 'true')
  await p.keyboard.type('2')
  await p.getByText(/Serve: easy, 1 → 1/).waitFor()
  // The next set is a click away
  await p.getByRole('button', { name: 'Next set' }).click()
  assert.equal(await p.getByLabel('Set number').inputValue(), '2')
  await p.getByLabel('Set number').selectOption('1')
  await sides.getByRole('button', { name: 'My team' }).click()

  // A second video, for set 2: the set follows the video, and an action reopens the right one
  const second = path.join(folder, 'Match set 2.mp4')
  await link(video, second).catch(() => copyFile(video, second))
  await p.getByRole('button', { name: '+ Video' }).click()
  await p.locator('.video-column input[type=file]').setInputFiles(second)
  await p.getByRole('button', { name: 'Set 2', exact: true }).waitFor()
  await videoReady(p)
  await seek(p, 20)
  await p.keyboard.type('7a4')
  await p.getByRole('button', { name: /0:20.*7 Sacha Attack/ }).click()
  assert.deepEqual(await p.locator('.scores b').allInnerTexts(), ['1–2'])
  await shoot(p, '3-two-videos')
  await p.getByRole('button', { name: 'Set 1', exact: true }).click()
  await videoReady(p)
  await p.getByRole('button', { name: /0:20.*7 Sacha Attack/ }).click()
  await p.waitForFunction(() => document.querySelector('.video-tabs [aria-pressed=true]')?.textContent === 'Set 2' && Math.abs((document.querySelector('video')?.currentTime ?? 0) - 17.5) < 1.5)
  await p.getByRole('button', { name: 'Keep as a clip' }).last().click()
  await sides.getByRole('button', { name: 'Opponent' }).click()
  await videoReady(p)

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
  await sides.getByRole('button', { name: 'My team' }).click()
  await p.getByRole('button', { name: 'Statistics' }).click()
  await p.getByRole('button', { name: /7 Sacha, attack: kill/ }).click()
  await p.waitForFunction(() => Math.abs(document.querySelector('video')!.currentTime - 7.5) < 1.5)
  await p.getByRole('button', { name: 'Add to the clips' }).click()
  await sides.getByRole('button', { name: 'Opponent' }).click()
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

  // The clips of the opponent, then ours: a montage from two videos
  assert.equal(await p.getByRole('button', { name: 'Clips (1)' }).count(), 1)
  await sides.getByRole('button', { name: 'My team' }).click()
  await p.getByRole('button', { name: /^Clips/ }).click()
  const [file] = await Promise.all([p.waitForEvent('download', { timeout: 60_000 }), p.getByRole('button', { name: 'Download as a single montage' }).click()])
  assert((await stat(await file.path())).size > 100_000)

  // Save the clips and the match in a folder
  await p.getByRole('button', { name: 'Save 2 clips in the folder' }).click()
  await p.getByText('2 clips saved in the folder of the match.').waitFor({ timeout: 60_000 })
  await p.getByRole('button', { name: 'All the clips are saved' }).waitFor()
  await sides.getByRole('button', { name: 'Opponent' }).click()
  await p.getByRole('button', { name: 'Save 1 clip in the folder' }).click()
  await p.getByText('1 clip saved in the folder of the match.').waitFor({ timeout: 60_000 })
  await sides.getByRole('button', { name: 'My team' }).click()
  await p.getByText('Saved in the folder', { exact: true }).waitFor()
  await shoot(p, '5-clips')
  const saved = await p.evaluate(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('Volley')
    const files: string[] = []
    for await (const d of root.values()) if (d.kind === 'directory') for await (const f of d.values()) files.push(`${d.name}/${f.name}`)
    return files.sort()
  })
  assert.equal(saved.length, 4)
  assert(saved.every((f) => / Home Club - Visitors\//.test(f)))
  assert.equal(saved.filter((f) => f.endsWith('.mp4')).length, 3)
  // A longer clip has to be cut again
  await p.locator('.durations select').last().selectOption('6')
  await p.getByRole('button', { name: 'Save 2 clips in the folder' }).waitFor()
  await p.locator('.durations select').last().selectOption('5')
  await p.getByRole('button', { name: 'All the clips are saved' }).waitFor()
  await p.waitForTimeout(800)
  await p.close()

  // On another computer: nothing in the browser, only the folder. The clips play without the videos.
  const q = await open()
  await q.goto('about:blank')
  await q.goto(address)
  await q.getByText('Saved in the folder “Volley”.').waitFor()
  await q.evaluate(() => new Promise((resolve) => {
    const req = indexedDB.open('volleysis')
    req.onsuccess = () => {
      const tr = req.result.transaction(['matches', 'videos'], 'readwrite')
      tr.objectStore('matches').clear()
      tr.objectStore('videos').clear()
      tr.oncomplete = () => resolve(req.result.close())
    }
  }))
  await q.reload()
  await q.getByText('No match yet.').waitFor()
  await shoot(q, '6-choose-folder')
  await q.getByRole('button', { name: 'Choose the folder' }).click()
  await q.locator('.matches').getByRole('link', { name: 'My team 4 actions' }).waitFor()
  await q.locator('.matches').getByRole('link', { name: 'My team' }).click()
  await q.getByRole('button', { name: /^Clips/ }).click()
  await q.locator('.clips .open').first().click()
  await videoReady(q)
  assert.match(await q.locator('video').getAttribute('src') ?? '', /^blob:/)
  assert(Math.abs((await q.evaluate(() => document.querySelector('video')!.duration)) - 8) < 0.5)
  await q.getByText('Saved clip.').waitFor()
  await shoot(q, '6-clip-without-video')
  // The montage no longer needs the videos either
  const [again] = await Promise.all([q.waitForEvent('download', { timeout: 60_000 }), q.getByRole('button', { name: 'Download as a single montage' }).click()])
  assert((await stat(await again.path())).size > 100_000)
  // A statistic plays the saved passages
  await q.getByRole('button', { name: 'Statistics' }).click()
  await q.getByRole('button', { name: /7 Sacha, attack: kill/ }).click()
  await videoReady(q)

  // The folder opens by itself the next time
  await q.goto('about:blank')
  await q.goto(address)
  await q.getByText('Saved in the folder “Volley”.').waitFor()
  await q.getByRole('button', { name: 'See a sample match' }).click()
  await q.getByText('Saved in the folder', { exact: true }).waitFor()

  // Every tab fits in the window in both languages, from an upright iPad to a large screen
  const matchUrl = q.url()
  const sidesOf = (i: number) => q.locator('.sides button').nth(i)
  for (const l of ['en', 'fr']) {
    await q.goto(`${address}#/`)
    await q.locator('footer select').selectOption(l)
    await q.locator(`html[lang=${l}] .matches li`).nth(1).waitFor()
    await shoot(q, `7-home-${l}`)
    await q.goto(matchUrl)
    for (const [w, h] of [[1440, 900], [820, 1180], [1180, 820], [1024, 768], [1280, 650], [1920, 970], [390, 780]]) {
      await q.setViewportSize({ width: w, height: h })
      for (const [s, i, tab] of [[0, 0, 'entry'], [0, 1, 'stats'], [0, 1, 'rotations'], [0, 2, 'clips'], [1, 0, 'opponent-entry'], [1, 1, 'opponent'], [1, 1, 'opponent-rotations'], [1, 2, 'opponent-clips']] as const) {
        await sidesOf(s).click()
        await q.locator('nav button').nth(i).click()
        if (tab.endsWith('rotations')) await q.getByRole('button', { name: 'Rotations' }).click()
        await q.waitForTimeout(80)
        const out = await q.evaluate(() => {
          const l = [document.documentElement, ...(innerWidth > 620 ? document.querySelectorAll('.fit') : [])].filter(
            (e) => e.clientHeight && (e.scrollHeight > e.clientHeight + 2 || e.scrollWidth > e.clientWidth + 2),
          )
          const header = document.querySelector('.match-bar')!
          const bar = header.clientHeight
          return [
            ...l.map((e) => `${e.className || 'page'} ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`),
            ...(header.scrollWidth > header.clientWidth + 1 ? [`bar ${header.scrollWidth} in ${header.clientWidth}`] : []),
            ...(innerWidth > 620 && bar > 70 ? [`bar ${bar}`] : []),
          ]
        })
        await shoot(q, `screen-${l}-${w}x${h}-${tab}`)
        if (out.length) overflows.push(`${l} ${w}x${h} ${tab}: ${out.join(', ')}`)
      }
    }
    await q.setViewportSize({ width: 1440, height: 900 })
  }
  assert.deepEqual(overflows, [])
  assert.deepEqual(errors, [])
  console.log('Walkthrough complete.')
} finally {
  await browser.close()
  await rm(folder, { recursive: true, force: true })
}
