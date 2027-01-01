# 0906: `whippet start` in a container

**Status:** accepted by the lead, 2027-01-01. Closes item 6 of [0875](0875-first-hour-findings.md) (low). No new
dependency.

## Problem

`whippet start` prints `listening on http://localhost:3000/` for an all-interfaces address (0875's fix for Chrome
on Windows). Inside a container that link is the container's own: the host reaches the server only through the
port `docker run -p` maps, which the process cannot see. A server on `127.0.0.1` inside a container cannot be
reached from the host at all, and said nothing.

## Decision

- **Detect a container**, as a guess used only for this line: `/.dockerenv` (Docker), `/run/.containerenv`
  (Podman), `KUBERNETES_SERVICE_HOST`, or `docker`, `containerd`, `kubepods`, `libpod` or `lxc` in
  `/proc/1/cgroup`. No dependency; each check is a file read at startup.
- **In a container**, the line keeps the address the server really listens on and says how to reach it, such as
  "listening on http://0.0.0.0:3000/ inside a container; from the host, open the port mapped to 3000", followed
  by an example of `docker run -p 8080:3000`. On a loopback address it says that only the container reaches it
  and to set `HOST=0.0.0.0`.
- **Outside a container** nothing changes. The line still starts `listening on http://`, which scripts and the
  repository's tests read.
- The deploying guide's Docker section says which port to open.
- A wrong guess costs one sentence of advice, never a refused start.
