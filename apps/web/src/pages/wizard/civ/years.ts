/** How a year is written on the Civilisations screen, the same everywhere: "2,133 ya", "Now". */

/** "2,133 ya" for the past, "Now" for the present; the tooltip is the long form. */
export function agoShort(year: number): string {
  return year >= 0 ? "Now" : `${(-year).toLocaleString("en")} ya`;
}

/** "2,133 years ago", "now". */
export function agoLong(year: number): string {
  return year >= 0 ? "now" : `${(-year).toLocaleString("en")} years ago`;
}
