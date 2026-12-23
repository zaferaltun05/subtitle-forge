/** An expected mistake. `key` is translated by the page, `params` fill the gaps of the text. */
export class Problem extends Error {
  key: string;
  params: Record<string, string | number>;
  constructor(key: string, params: Record<string, string | number> = {}) {
    super(`${key} ${JSON.stringify(params)}`);
    this.key = key;
    this.params = params;
  }
}
