import { BlobSource, BufferTarget, Conversion, Input, Output, WEBM, WebMOutputFormat } from "mediabunny";

/**
 * MediaRecorder writes WebM as a live stream: no duration in the header and no index, so players show no length and
 * cannot seek. This copies the packets as they are, without encoding anything again, into a file that has both.
 */
export async function withDuration(recording: Blob): Promise<Blob> {
  const input = new Input({ source: new BlobSource(recording), formats: [WEBM] });
  try {
    const target = new BufferTarget();
    const output = new Output({ format: new WebMOutputFormat(), target });
    const conversion = await Conversion.init({ input, output, showWarnings: false });
    if (!conversion.isValid || conversion.discardedTracks.length > 0) throw new Error("The recording has a track that cannot be copied");
    await conversion.execute();
    return new Blob([target.buffer!], { type: recording.type });
  } finally {
    input.dispose();
  }
}
