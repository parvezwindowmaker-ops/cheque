import type { FastifyReply, FastifyRequest } from 'fastify';
import type { ZodType } from 'zod';

/** Thrown anywhere in a route to answer with `{ error: { code, message } }`. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly headers: Record<string, string> = {},
  ) {
    super(message);
  }
}

export function fail(reply: FastifyReply, status: number, code: string, message: string): FastifyReply {
  return reply.code(status).send({ error: { code, message } });
}

function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    const first = result.error.issues[0];
    const where = first.path.length ? `${first.path.join('.')}: ` : '';
    throw new HttpError(400, 'invalid', `${where}${first.message}`);
  }
  return result.data;
}

export function parseBody<T>(schema: ZodType<T>, request: FastifyRequest): T {
  return parse(schema, request.body ?? {});
}

export function parseQuery<T>(schema: ZodType<T>, request: FastifyRequest): T {
  return parse(schema, request.query ?? {});
}

/** Reads a positive whole number from the URL, e.g. `/api/layouts/:id`. Anything else is a 404. */
export function idParam(request: FastifyRequest, name = 'id'): number {
  const raw = (request.params as Record<string, string>)[name];
  if (!/^[1-9]\d{0,14}$/.test(raw ?? '')) throw new HttpError(404, 'not_found', 'Not found');
  return Number(raw);
}
