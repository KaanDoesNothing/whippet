/**
 * What `whippet start` prints once it listens (decision 0906). Inside a container, `localhost:3000` is the
 * container's own address: the host reaches it only through a mapped port, which the server cannot see, so the line
 * says so instead of printing a link that may not open.
 */
import { existsSync, readFileSync } from "node:fs";

/**
 * How {@link inContainer} looks at the system; replaced in tests.
 *
 * @example
 * ```ts
 * const probe: ContainerProbe = { exists: () => false, read: () => "", env: {} };
 * ```
 */
export interface ContainerProbe {
  readonly exists: (path: string) => boolean;
  /** The file's text, or `""` when it cannot be read. */
  readonly read: (path: string) => string;
  readonly env: Readonly<Record<string, string | undefined>>;
}

const SYSTEM: ContainerProbe = {
  exists: existsSync,
  read: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return "";
    }
  },
  env: process.env,
};

/**
 * Whether this process runs in a container: Docker's `/.dockerenv`, Podman's `/run/.containerenv`, a Kubernetes pod,
 * or a container runtime named in `/proc/1/cgroup`. A guess, used only for what to print.
 *
 * @example
 * ```ts
 * inContainer(); // true under `docker run`
 * ```
 */
export function inContainer(probe: ContainerProbe = SYSTEM): boolean {
  if (probe.exists("/.dockerenv") || probe.exists("/run/.containerenv")) return true;
  if (probe.env.KUBERNETES_SERVICE_HOST !== undefined) return true;
  return /docker|containerd|kubepods|libpod|lxc/.test(probe.read("/proc/1/cgroup"));
}

const ALL_INTERFACES = new Set(["0.0.0.0", "[::]"]);
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/**
 * The line `whippet start` prints once it listens. Outside a container, the address a browser can open. Inside
 * one, the address as the container sees it, and how the host reaches it: through the port mapped to it, or not at
 * all while it listens on the container's loopback.
 *
 * @example
 * ```ts
 * listeningMessage(new URL("http://0.0.0.0:3000/"), false); // "listening on http://localhost:3000/"
 * listeningMessage(new URL("http://0.0.0.0:3000/"), true);
 * // "listening on http://0.0.0.0:3000/ inside a container; from the host, open the port mapped to 3000
 * //  (docker run -p 8080:3000 serves http://localhost:8080/)"
 * ```
 */
export function listeningMessage(url: URL | undefined, container: boolean): string {
  if (url === undefined) return "listening";
  if (!container) {
    if (!ALL_INTERFACES.has(url.hostname)) return `listening on ${url.href}`;
    const shown = new URL(url.href);
    // Some browsers refuse http://0.0.0.0:3000/, Chrome on Windows among them.
    shown.hostname = "localhost";
    return `listening on ${shown.href}`;
  }
  if (LOOPBACK.has(url.hostname)) {
    return `listening on ${url.href} inside a container, where only the container reaches it; set HOST=0.0.0.0 to serve the host`;
  }
  const port = url.port === "" ? "80" : url.port;
  return (
    `listening on ${url.href} inside a container; from the host, open the port mapped to ${port} ` +
    `(docker run -p 8080:${port} serves http://localhost:8080/)`
  );
}
