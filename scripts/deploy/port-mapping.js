/**
 * The port publication of the containers that `scripts/deploy/container.js` starts.
 *
 * The host port is bound to the loopback address by default: in a deployment, the host's nginx is
 * the only intended client of the container, so the application port must not be reachable from
 * other hosts. The `host:hostPort:containerPort` form works with podman 3.x (CNI portmap), podman
 * 4+/5 (netavark, pasta) and docker.
 *
 * See docs/development/deployment.md#port-binding.
 */

/** Host address the container port is published on unless another one is given */
export const DEFAULT_BIND_ADDRESS = '127.0.0.1';

/** Port the application listens on inside the container */
export const CONTAINER_PORT = 8000;

/**
 * The value of the `-p` option that publishes the application port.
 * @param {number} hostPort - Port on the host
 * @param {string} [bindAddress] - Host address to bind; `0.0.0.0` publishes on all interfaces
 * @returns {string} e.g. `127.0.0.1:8050:8000`, `[::1]:8050:8000`
 */
export function buildPortMapping(hostPort, bindAddress = DEFAULT_BIND_ADDRESS) {
  if (!Number.isInteger(hostPort) || hostPort < 1 || hostPort > 65535) {
    throw new Error(`Invalid host port: ${hostPort}`);
  }
  const address = (bindAddress || DEFAULT_BIND_ADDRESS).trim();
  if (!/^[0-9A-Fa-f.:]+$/.test(address)) {
    throw new Error(`Invalid bind address (an IPv4 or IPv6 address is required): ${address}`);
  }
  const host = address.includes(':') ? `[${address}]` : address;
  return `${host}:${hostPort}:${CONTAINER_PORT}`;
}

/**
 * The URL under which the published application port is reachable from the host itself.
 * @param {number} hostPort - Port on the host
 * @param {string} [bindAddress] - Host address the port is bound to
 * @returns {string} e.g. `http://127.0.0.1:8050`
 */
export function localUrl(hostPort, bindAddress = DEFAULT_BIND_ADDRESS) {
  const address = (bindAddress || DEFAULT_BIND_ADDRESS).trim();
  if (address === '0.0.0.0') return `http://127.0.0.1:${hostPort}`;
  if (address === '::') return `http://[::1]:${hostPort}`;
  return address.includes(':') ? `http://[${address}]:${hostPort}` : `http://${address}:${hostPort}`;
}
