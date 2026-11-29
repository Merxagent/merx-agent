/** Drops trailing slashes from a base URL without a regex, so a hostile value cannot make it slow. */
export function trimTrailingSlashes(url: string): string {
  let end = url.length;
  while (end > 0 && url[end - 1] === "/") end--;
  return url.slice(0, end);
}
