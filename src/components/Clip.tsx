/** Small paperclip in front of a record that has files attached. */
export function Clip({ n }: { n?: number }) {
  if (!n) return null;
  const label = `${n} file${n === 1 ? "" : "s"} attached`;
  return <span className="mr-1 cursor-default text-[11px]" title={label} aria-label={label} role="img">📎</span>;
}
