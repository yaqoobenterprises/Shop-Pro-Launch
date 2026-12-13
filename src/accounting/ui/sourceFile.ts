/** Preserve a source file's UTF-8 byte identity, including an initial BOM. */
export async function readUtf8Source(file: Pick<File, 'arrayBuffer'>): Promise<string> {
  const buffer = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer);
  } catch {
    throw new Error('The CSV must use valid UTF-8 encoding. Export it as UTF-8 and retry.');
  }
}
