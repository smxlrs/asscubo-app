import { sharedDestination } from '../lib/articleLinks';

let linkVisit = 0;

export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return sharedDestination(path, String(++linkVisit)) ?? path;
}
