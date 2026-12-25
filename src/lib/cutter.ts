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
  file: Blob
  start: number
  end: number
}

export interface CutOptions {
  /** Maximum height of the clip, in pixels. The video is never enlarged. */
  maxHeight?: number
  /** Target video bitrate, in bits per second. */
  bitrate?: number
  withSound?: boolean
  signal?: AbortSignal
  onProgress?: (fraction: number) => void
}

export class CutError extends Error {}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

interface Source {
  frames: CanvasSink
  audioTrack: InputAudioTrack | null
}

/**
 * Cuts one or more passages, from one or more videos, and joins them in a single MP4.
 * Files are read in small pieces: their size has no effect on memory.
 */
export async function cut(
  passages: Passage[],
  { maxHeight = 720, bitrate = 2_500_000, withSound = true, signal, onProgress }: CutOptions = {},
): Promise<Blob> {
  if (typeof VideoEncoder === 'undefined')
    throw new CutError('This browser cannot cut videos. Use a recent version of Chrome, Edge or Safari, on an https address.')
  const inputs: Input[] = []
  const sources = new Map<Blob, Source>()
  let size: { width: number; height: number } | undefined
  let output: Output | undefined

  const open = async (file: Blob): Promise<Source> => {
    const known = sources.get(file)
    if (known) return known
    const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS })
    inputs.push(input)
    const track = await input.getPrimaryVideoTrack()
    if (!track) throw new CutError('This file contains no video.')
    if (!(await track.canDecode()))
      throw new CutError('This browser cannot decode this video. Convert it to MP4 (H.264), then try again.')
    // The first video sets the output size; the others fit inside it without distortion.
    if (!size) {
      const scale = Math.min(1, maxHeight / track.displayHeight)
      size = { width: even(track.displayWidth * scale), height: even(track.displayHeight * scale) }
    }
    const audioTrack = withSound ? await input.getPrimaryAudioTrack() : null
    const source: Source = {
      frames: new CanvasSink(track, { ...size, fit: 'contain', poolSize: 2 }),
      audioTrack: audioTrack && (await audioTrack.canDecode()) ? audioTrack : null,
    }
    sources.set(file, source)
    return source
  }

  try {
    for (const p of passages) await open(p.file)
    if (!size) throw new CutError('There is nothing to cut.')
    const { width, height } = size
    const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], { width, height, bitrate })
    if (!codec) throw new CutError('This browser cannot encode video clips.')

    const target = new BufferTarget()
    output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target })
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d', { alpha: false })!
    const videoOut = new CanvasSource(canvas, { codec, bitrate, keyFrameInterval: 2 })
    output.addVideoTrack(videoOut)

    let audioOut: AudioSampleSource | undefined
    const reference = [...sources.values()].find((s) => s.audioTrack)?.audioTrack
    if (reference) {
      const audioCodec = await getFirstEncodableAudioCodec(['aac', 'opus'], {
        numberOfChannels: reference.numberOfChannels,
        sampleRate: reference.sampleRate,
        bitrate: 96_000,
      })
      if (audioCodec) {
        audioOut = new AudioSampleSource({ codec: audioCodec, bitrate: 96_000 })
        output.addAudioTrack(audioOut)
      }
    }
    await output.start()

    const total = passages.reduce((s, p) => s + p.end - p.start, 0)
    let offset = 0

    for (const { file, start, end } of passages) {
      const { frames, audioTrack } = await open(file)
      const base = offset
      let actualEnd = base

      const copyVideo = async () => {
        for await (const { canvas: frame, timestamp, duration } of frames.canvases(start, end)) {
          signal?.throwIfAborted()
          // The first frame may start slightly before the passage: bring it back to the start.
          const t = Math.max(0, timestamp - start)
          const length = Math.min(timestamp + duration, end) - start - t
          if (length <= 0) continue
          context.drawImage(frame, 0, 0)
          await videoOut.add(base + t, length)
          actualEnd = Math.max(actualEnd, base + t + length)
          onProgress?.(Math.min(1, (base + t) / total))
        }
      }
      const copyAudio = async () => {
        // One MP4 cannot mix two audio formats: a video with a different one stays silent.
        if (!audioOut || !audioTrack || audioTrack.sampleRate !== reference!.sampleRate || audioTrack.numberOfChannels !== reference!.numberOfChannels) return
        for await (const sample of new AudioSampleSink(audioTrack).samples(start, end)) {
          try {
            signal?.throwIfAborted()
            const t = sample.timestamp - start
            if (t < 0 || t + sample.duration > end - start) continue
            sample.setTimestamp(base + t)
            await audioOut.add(sample)
          } finally {
            sample.close()
          }
        }
      }
      await Promise.all([copyVideo(), copyAudio()])
      if (actualEnd === base) throw new CutError('This passage is outside the video.')
      offset = actualEnd
    }

    await output.finalize()
    onProgress?.(1)
    return new Blob([target.buffer!], { type: 'video/mp4' })
  } catch (e) {
    if (output && output.state !== 'finalized') await output.cancel().catch(() => {})
    throw e
  } finally {
    for (const i of inputs) i.dispose()
  }
}
