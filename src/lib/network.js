'use strict';

// Which network connections webtmux accepts. By default only this machine and the tailnet, even
// though the server listens on every address. WEB_TMUX_ALLOW opens it to other ranges.

const net = require('net');

const TAILNET = '100.64.0.0/10';
const LOOPBACK = /^(::1|(::ffff:)?127\..*)$/;

function connectionFilter(value) {
  const list = new net.BlockList();
  for (const entry of String(value || TAILNET).split(',')) {
    const [address, bits, extra] = entry.trim().split('/');
    if (!net.isIPv4(address) || !/^\d{1,2}$/.test(bits || '') || Number(bits) > 32 || extra !== undefined) {
      throw new Error(`WEB_TMUX_ALLOW needs ranges like ${TAILNET}, not "${entry}"`);
    }
    list.addSubnet(address, Number(bits), 'ipv4');
  }
  const listed = (address) => Boolean(address) && list.check(address, net.isIPv6(address) ? 'ipv6' : 'ipv4');
  // Both ends must be in range, so a packet from elsewhere aimed at the tailnet address is refused,
  // and so is one from a look-alike address that arrives on another network.
  return ({ remoteAddress, localAddress }) => LOOPBACK.test(remoteAddress || '')
    || (listed(remoteAddress) && listed(localAddress));
}

module.exports = { connectionFilter, TAILNET };
