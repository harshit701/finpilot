import { AsyncLocalStorage } from 'node:async_hooks';

export interface RequestContext {
  /** The correlation identifier: one per request, carried through every layer. */
  requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const runWithRequestContext = <T>(ctx: RequestContext, fn: () => T): T =>
  storage.run(ctx, fn);

export const getRequestId = (): string | undefined =>
  storage.getStore()?.requestId;

/** An id sent by a caller is kept only if it is short and plain, so it cannot inject into logs. */
export const SAFE_REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
