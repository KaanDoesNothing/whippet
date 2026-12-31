/**
 * Live uploads in the browser (decision 0456): a bound file input posts its file to `<path>/upload` as soon as it
 * is chosen, and its bound value becomes the token the server answers. The next action waits for the upload.
 * Progress is shown on `progress(data-progress-for="<input id>")` and fired as `whippet:upload-progress`.
 */

/**
 * The event fired on the file input while its file uploads; `detail` is `{ loaded, total }` in bytes.
 *
 * @example
 * ```ts
 * input.addEventListener(UPLOAD_PROGRESS, (event) => console.log(event.detail.loaded));
 * ```
 */
export const UPLOAD_PROGRESS = "whippet:upload-progress";

/** Shows progress on the input's progress elements and fires {@link UPLOAD_PROGRESS}. */
function progress(input: HTMLInputElement, loaded: number, total: number): void {
  if (input.id !== "") {
    for (const bar of document.querySelectorAll(`progress[data-progress-for="${CSS.escape(input.id)}"]`)) {
      if (bar instanceof HTMLProgressElement) {
        bar.max = total;
        bar.value = loaded;
      }
    }
  }
  input.dispatchEvent(new CustomEvent(UPLOAD_PROGRESS, { bubbles: true, detail: { loaded, total } }));
}

/**
 * Uploads the input's file and resolves to the bound value: the server's token, the refusal marker it answered
 * (`"!fileSize"`, `"!fileType"`, so the action shows the field's message), or `""` when nothing was chosen or the
 * upload failed. `XMLHttpRequest`, because `fetch` reports no upload progress.
 *
 * @example
 * ```ts
 * changed.set("avatar", uploadFile(input, "/_whippet"));
 * ```
 */
export function uploadFile(input: HTMLInputElement, endpoint: string): Promise<string> {
  const file = input.files?.[0];
  if (file === undefined) return Promise.resolve("");
  return new Promise((resolve) => {
    const request = new XMLHttpRequest();
    request.open("POST", `${endpoint}/upload`);
    request.responseType = "json";
    request.upload.addEventListener("progress", (event) => {
      progress(input, event.loaded, event.lengthComputable ? event.total : file.size);
    });
    request.addEventListener("load", () => {
      const body: unknown = request.response;
      const value = (key: string): unknown =>
        typeof body === "object" && body !== null ? Reflect.get(body, key) : undefined;
      const token = value("token") ?? value("refused");
      if (typeof token === "string") progress(input, file.size, file.size);
      resolve(typeof token === "string" ? token : "");
    });
    request.addEventListener("error", () => {
      resolve("");
    });
    const data = new FormData();
    data.append("file", file);
    request.send(data);
  });
}
