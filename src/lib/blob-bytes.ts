/**
 * Read bytes from a Blob. Safari 16 has Blob.arrayBuffer(); FileReader is a
 * fallback if a host Blob is missing it.
 */
export async function readBlobBytes(blob: Blob, start = 0, end?: number): Promise<Uint8Array> {
  const slice = start === 0 && end === undefined ? blob : blob.slice(start, end);
  if (typeof slice.arrayBuffer === "function") {
    return new Uint8Array(await slice.arrayBuffer());
  }
  const buffer = await readWithFileReader(slice);
  return new Uint8Array(buffer);
}

export async function readBlobArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  const bytes = await readBlobBytes(blob);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function readWithFileReader(blob: Blob): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === "undefined") {
      reject(new Error("This browser cannot read the file bytes."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (reader.result instanceof ArrayBuffer) resolve(reader.result);
      else reject(new Error("This browser cannot read the file bytes."));
    };
    reader.onerror = () => reject(reader.error ?? new Error("This browser cannot read the file bytes."));
    reader.readAsArrayBuffer(blob);
  });
}
