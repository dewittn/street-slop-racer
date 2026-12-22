export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function toErrorResponse(error: unknown): Response {
  if (error instanceof HttpError) return Response.json({ error: error.message }, { status: error.status });
  process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
  return Response.json({ error: "The game server hit an unexpected problem." }, { status: 500 });
}
