/**
 * Runs search and replace in a separate thread. Some regular expressions, like (a+)+$, can take years.
 * The thread is stopped after a while, so such an expression never blocks the server or the page.
 */
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import type { Cue } from '../core/cues.ts';
import { Problem } from '../core/problem.ts';
import { replaceAll, type Hit, type Rule } from '../core/replace.ts';

type Result = { cues: Cue[]; hits: Hit[]; total: number };
interface Work { replacer: true; lists: Cue[][]; rules: Rule[]; turkish: boolean }
let running = 0;

export async function replaceSafely(lists: Cue[][], rules: Rule[], turkish: boolean, limitMs = 3000): Promise<Result[]> {
  if (running >= 4) throw new Problem('busy');
  running += 1;
  const worker = new Worker(new URL(import.meta.url), { workerData: { replacer: true, lists, rules, turkish } satisfies Work });
  let timer: NodeJS.Timeout | undefined;
  try {
    const answer = await new Promise<{ results: Result[] } | { key: string; params: Problem['params'] }>((resolve, reject) => {
      worker.once('message', resolve);
      worker.once('error', reject);
      // The clock starts when the thread is ready, so a slow start of the thread does not count.
      worker.once('online', () => {
        timer = setTimeout(() => reject(new Problem('regexTimeout', { seconds: limitMs / 1000 })), limitMs);
      });
    });
    if ('key' in answer) throw new Problem(answer.key, answer.params);
    return answer.results;
  } finally {
    clearTimeout(timer);
    await worker.terminate();
    running -= 1;
  }
}

if (!isMainThread && (workerData as Partial<Work> | null)?.replacer) {
  const { lists, rules, turkish } = workerData as Work;
  try {
    parentPort!.postMessage({ results: lists.map((cues) => replaceAll(cues, rules, turkish)) });
  } catch (e) {
    if (!(e instanceof Problem)) throw e;
    parentPort!.postMessage({ key: e.key, params: e.params });
  }
}
