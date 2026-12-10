/** Vercel rejects a request over about 4.5 MB (HTTP 413) before our code runs, so the size is checked in the browser first. */
export const MAX_UPLOAD_BYTES = 4_400_000;

export const tooLarge = (f: File) =>
  f.size > MAX_UPLOAD_BYTES
    ? `${f.name} is ${(f.size / 1_000_000).toFixed(1)} MB. The most that can be uploaded is 4.4 MB: delete the rows you did not change (keep the header row), save, and choose the file again.`
    : null;
