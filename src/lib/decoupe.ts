import {
  ALL_FORMATS,
  AudioSampleSink,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from 'mediabunny'

export interface Passage {
  debut: number
  fin: number
}

export interface OptionsDecoupe {
  /** Hauteur maximale de l'extrait, en pixels. La vidéo n'est jamais agrandie. */
  hauteurMax?: number
  /** Débit vidéo visé, en bits par seconde. */
  debit?: number
  avecSon?: boolean
  signal?: AbortSignal
  progression?: (fraction: number) => void
}

export class ErreurDecoupe extends Error {}

const pair = (n: number) => Math.max(2, Math.round(n / 2) * 2)

/**
 * Découpe un ou plusieurs passages et les met bout à bout dans un seul MP4.
 * Le fichier source est lu par petits morceaux : sa taille n'a pas d'effet sur la mémoire.
 */
export async function decouper(
  fichier: Blob,
  passages: Passage[],
  { hauteurMax = 720, debit = 2_500_000, avecSon = true, signal, progression }: OptionsDecoupe = {},
): Promise<Blob> {
  if (typeof VideoEncoder === 'undefined') {
    throw new ErreurDecoupe(
      "Ce navigateur ne sait pas découper la vidéo. Utilise une version récente de Chrome, Edge ou Safari, sur une adresse en https.",
    )
  }
  const input = new Input({ source: new BlobSource(fichier), formats: ALL_FORMATS })
  let output: Output | undefined
  try {
    const piste = await input.getPrimaryVideoTrack()
    if (!piste) throw new ErreurDecoupe('Ce fichier ne contient pas de vidéo.')
    if (!(await piste.canDecode())) {
      throw new ErreurDecoupe(
        'Ce navigateur ne sait pas décoder cette vidéo. Convertis-la en MP4 (H.264) puis réessaie.',
      )
    }
    const echelle = Math.min(1, hauteurMax / piste.displayHeight)
    const width = pair(piste.displayWidth * echelle)
    const height = pair(piste.displayHeight * echelle)

    const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height, bitrate: debit })
    if (!codec) throw new ErreurDecoupe("Ce navigateur ne sait pas encoder d'extraits vidéo.")

    const cible = new BufferTarget()
    output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: cible })

    const images = new CanvasSink(piste, { width, height, fit: 'fill', poolSize: 2 })
    const toile = new OffscreenCanvas(width, height)
    const contexte = toile.getContext('2d', { alpha: false })!
    const sortieVideo = new CanvasSource(toile, { codec, bitrate: debit, keyFrameInterval: 2 })
    output.addVideoTrack(sortieVideo)

    let sonSource: AudioSampleSink | undefined
    let sortieSon: AudioSampleSource | undefined
    const pisteSon = avecSon ? await input.getPrimaryAudioTrack() : null
    if (pisteSon && (await pisteSon.canDecode())) {
      const codecSon = await getFirstEncodableAudioCodec(['aac', 'opus'], {
        numberOfChannels: pisteSon.numberOfChannels,
        sampleRate: pisteSon.sampleRate,
        bitrate: 96_000,
      })
      if (codecSon) {
        sonSource = new AudioSampleSink(pisteSon)
        sortieSon = new AudioSampleSource({ codec: codecSon, bitrate: 96_000 })
        output.addAudioTrack(sortieSon)
      }
    }
    await output.start()

    const total = passages.reduce((s, p) => s + p.fin - p.debut, 0)
    let decalage = 0

    for (const { debut, fin } of passages) {
      const base = decalage
      let finReelle = base

      const video = async () => {
        for await (const { canvas, timestamp, duration } of images.canvases(debut, fin)) {
          signal?.throwIfAborted()
          // La première image peut commencer un peu avant le passage : on la ramène au début.
          const t = Math.max(0, timestamp - debut)
          const duree = Math.min(timestamp + duration, fin) - debut - t
          if (duree <= 0) continue
          contexte.drawImage(canvas, 0, 0)
          await sortieVideo.add(base + t, duree)
          finReelle = Math.max(finReelle, base + t + duree)
          progression?.(Math.min(1, (base + t) / total))
        }
      }
      const son = async () => {
        if (!sonSource || !sortieSon) return
        for await (const echantillon of sonSource.samples(debut, fin)) {
          try {
            signal?.throwIfAborted()
            const t = echantillon.timestamp - debut
            if (t < 0 || t + echantillon.duration > fin - debut) continue
            echantillon.setTimestamp(base + t)
            await sortieSon.add(echantillon)
          } finally {
            echantillon.close()
          }
        }
      }
      await Promise.all([video(), son()])
      if (finReelle === base) throw new ErreurDecoupe('Ce passage est en dehors de la vidéo.')
      decalage = Math.max(finReelle, base)
    }

    await output.finalize()
    progression?.(1)
    return new Blob([cible.buffer!], { type: 'video/mp4' })
  } catch (e) {
    if (output && output.state !== 'finalized') await output.cancel().catch(() => {})
    throw e
  } finally {
    input.dispose()
  }
}
