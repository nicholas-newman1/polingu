import { httpsCallable, type Functions, type HttpsCallableOptions } from 'firebase/functions';
import { overConnection } from './connection';

/** `httpsCallable`, which rejects with an OfflineError as soon as there is no connection. */
export function callable<Request, Response>(
  functions: Functions,
  name: string,
  options?: HttpsCallableOptions
) {
  const call = httpsCallable<Request, Response>(functions, name, options);
  return (data?: Request) => overConnection(() => call(data));
}
