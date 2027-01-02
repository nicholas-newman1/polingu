/**
 * The app's own host, which src/lib/connection.ts asks to find out whether there is a connection.
 * tests/setup/unit.ts answers for it. While `navigator.onLine` is true it answers unless
 * `host.answers` is false, as on a connection that is there but carries nothing.
 */
export const host = { answers: true };

export const isHostCheck = (input: unknown, init?: RequestInit) =>
  input === '/index.html' && init?.method === 'HEAD';

export async function answerHostCheck(): Promise<Response> {
  if (!navigator.onLine || !host.answers) throw new DOMException('No answer', 'TimeoutError');
  return new Response(null, { status: 200 });
}

/** A `fetch` for vi.stubGlobal that leaves everything but the connection check to `fetchMock`. */
export const fetchBesideHost =
  (fetchMock: (url: string) => Promise<unknown>) => (input: string, init?: RequestInit) =>
    isHostCheck(input, init) ? answerHostCheck() : fetchMock(input);
