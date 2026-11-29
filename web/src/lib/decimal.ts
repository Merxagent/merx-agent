/** "1.500000" → "1.5", "10.000" → "10", "250" → "250". Done without a regex, so a long input cannot make it slow. */
export function trimDecimalZeros(value: string): string {
  if (!value.includes(".")) return value;
  let end = value.length;
  while (value[end - 1] === "0") end--;
  if (value[end - 1] === ".") end--;
  return value.slice(0, end);
}
