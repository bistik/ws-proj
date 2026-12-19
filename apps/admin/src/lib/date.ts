// The date is a plain ISO prefix. It keeps the server render and the
// client hydration identical, with no locale or zone shift.
export function isoDatePrefix(value: string) {
  return value.slice(0, 10)
}
