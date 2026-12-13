/** SHA-256 of some bytes, as 64 hex characters. Works in the browser and in Node. */
export async function sha256Hex(bytes: BufferSource): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * The id the viewer gives an opened file: a fingerprint of its contents. The
 * same file always gets the same id, whatever it is called, so its search
 * vectors are found again and saving it again replaces the earlier copy. Two
 * different files never share one, even with the same name and size.
 */
export async function documentIdFor(file: Blob): Promise<string> {
  return `file:${await sha256Hex(await file.arrayBuffer())}`;
}

/**
 * True for a key built from the id files had before November 2026,
 * `file:<name>:<size>`. Nothing asks for those any more, so whatever is
 * stored under them can go. Keys may carry a suffix after "|", such as the
 * model that made a document's vectors.
 */
export function isRetiredDocumentKey(key: string): boolean {
  const [id = ""] = key.split("|");
  return id.startsWith("file:") && !/^file:[0-9a-f]{64}$/.test(id);
}
