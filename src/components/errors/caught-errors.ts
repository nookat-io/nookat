export function leaveCaughtErrorsToTheirBoundary() {}

export function logCaughtErrorWhileDeveloping(
  error: unknown,
  componentStack: string
) {
  if (import.meta.env.DEV) {
    console.error(error, componentStack);
  }
}
