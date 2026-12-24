import { sharedDestination } from '../lib/articleLinks';

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return sharedDestination(path) ?? path;
}
