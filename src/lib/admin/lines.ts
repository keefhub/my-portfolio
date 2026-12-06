// Splits a stream of text chunks into the pieces between a delimiter. Client-safe: no browser or server API is used.
// With `crlf` every "\r\n" is read as "\n" first (the delimiter is then written with "\n"). A final piece with no
// delimiter after it is passed on only with `keepRest`; otherwise it is dropped as an unfinished piece.
export async function* splitLines(
  chunks: AsyncIterable<string>,
  delimiter: string,
  options: { crlf?: boolean; keepRest?: boolean } = {},
): AsyncGenerator<string> {
  let buffer = "";
  for await (const chunk of chunks) {
    buffer += chunk;
    if (options.crlf) buffer = buffer.replace(/\r\n/g, "\n");
    let end = buffer.indexOf(delimiter);
    while (end !== -1) {
      const piece = buffer.slice(0, end);
      buffer = buffer.slice(end + delimiter.length);
      end = buffer.indexOf(delimiter);
      yield piece;
    }
  }
  if (options.keepRest) yield buffer;
}
