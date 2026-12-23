/** Looks for optional programs in the folders of PATH. It starts nothing and never tells where a program is. */
import fs from 'node:fs';
import path from 'node:path';

export interface Tool { id: 'ffmpeg' | 'whisper'; found: boolean }
const NAMES: Record<Tool['id'], string[]> = { ffmpeg: ['ffmpeg'], whisper: ['whisper-cli', 'whisper'] };

export function findTools(folders = (process.env.PATH ?? '').split(path.delimiter), windows = process.platform === 'win32'): Tool[] {
  const isFile = (file: string) => {
    try {
      return fs.statSync(file).isFile();
    } catch {
      return false;
    }
  };
  return (Object.keys(NAMES) as Tool['id'][]).map((id) => ({ id, found: folders.filter(Boolean).some((dir) => NAMES[id].some((name) => isFile(path.join(dir, windows ? `${name}.exe` : name)))) }));
}
