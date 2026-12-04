export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details: unknown = null,
    public readonly timedOut = false,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}
