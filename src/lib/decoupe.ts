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
  type InputAudioTrack,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from 'mediabunny'

export interface Passage {
  fichier: Blob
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

interface Source {
  images: CanvasSink
  pisteSon: InputAudioTrack | null
}

/**
 * Découpe un ou plusieurs passages, d'une ou plusieurs vidéos, et les met bout à bout dans un seul MP4.
 * Les fichiers sont lus par petits morceaux : leur taille n'a pas d'effet sur la mémoire.
 */
export async function decouper(
  passages: Passage[],
  { hauteurMax = 720, debit = 2_500_000, avecSon = true, signal, progression }: OptionsDecoupe = {},
): Promise<Blob> {
  if (typeof VideoEncoder === 'undefined') {
    throw new ErreurDecoupe(
      "Ce navigateur ne sait pas découper la vidéo. Utilise une version récente de Chrome, Edge ou Safari, sur une adresse en https.",
    )
  }
  const inputs: Input[] = []
  const sources = new Map<Blob, Source>()
  let taille: { width: number; height: number } | undefined
  let output: Output | undefined

  const ouvrir = async (fichier: Blob): Promise<Source> => {
    const connue = sources.get(fichier)
    if (connue) return connue
    const input = new Input({ source: new BlobSource(fichier), formats: ALL_FORMATS })
    inputs.push(input)
    const piste = await input.getPrimaryVideoTrack()
    if (!piste) throw new ErreurDecoupe('Ce fichier ne contient pas de vidéo.')
    if (!(await piste.canDecode())) {
      throw new ErreurDecoupe(
        'Ce navigateur ne sait pas décoder cette vidéo. Convertis-la en MP4 (H.264) puis réessaie.',
      )
    }
    // La première vidéo fixe le format de sortie ; les autres s'y inscrivent sans déformation.
    if (!taille) {
      const echelle = Math.min(1, hauteurMax / piste.displayHeight)
      taille = { width: pair(piste.displayWidth * echelle), height: pair(piste.displayHeight * echelle) }
    }
    const pisteSon = avecSon ? await input.getPrimaryAudioTrack() : null
    const source: Source = {
      images: new CanvasSink(piste, { ...taille, fit: 'contain', poolSize: 2 }),
      pisteSon: pisteSon && (await pisteSon.canDecode()) ? pisteSon : null,
    }
    sources.set(fichier, source)
    return source
  }

  try {
    for (const p of passages) await ouvrir(p.fichier)
    if (!taille) throw new ErreurDecoupe('Aucun passage à découper.')
    const { width, height } = taille
    const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height, bitrate: debit })
    if (!codec) throw new ErreurDecoupe("Ce navigateur ne sait pas encoder d'extraits vidéo.")

    const cible = new BufferTarget()
    output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: cible })
    const toile = new OffscreenCanvas(width, height)
    const contexte = toile.getContext('2d', { alpha: false })!
    const sortieVideo = new CanvasSource(toile, { codec, bitrate: debit, keyFrameInterval: 2 })
    output.addVideoTrack(sortieVideo)

    let sortieSon: AudioSampleSource | undefined
    const modele = [...sources.values()].find((s) => s.pisteSon)?.pisteSon
    if (modele) {
      const codecSon = await getFirstEncodableAudioCodec(['aac', 'opus'], {
        numberOfChannels: modele.numberOfChannels,
        sampleRate: modele.sampleRate,
        bitrate: 96_000,
      })
      if (codecSon) {
        sortieSon = new AudioSampleSource({ codec: codecSon, bitrate: 96_000 })
        output.addAudioTrack(sortieSon)
      }
    }
    await output.start()

    const total = passages.reduce((s, p) => s + p.fin - p.debut, 0)
    let decalage = 0

    for (const { fichier, debut, fin } of passages) {
      const { images, pisteSon } = await ouvrir(fichier)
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
        // Un même MP4 ne mélange pas deux formats de son : une vidéo au format différent reste muette.
        if (!sortieSon || !pisteSon || pisteSon.sampleRate !== modele!.sampleRate || pisteSon.numberOfChannels !== modele!.numberOfChannels) return
        for await (const echantillon of new AudioSampleSink(pisteSon).samples(debut, fin)) {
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
    for (const i of inputs) i.dispose()
  }
}
