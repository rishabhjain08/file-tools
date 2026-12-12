// Code in site/ that was copied from an upstream project. When the upstream
// copy under vendor/ changes, check-ports.mjs reports it so the change can be
// reviewed and, if useful, applied to our port by hand.
//
// After reviewing an upstream change, update `sha256` to the new value that
// check-ports.mjs prints (and `reviewedAt` to the upstream commit).
export const UPSTREAMS = {
  'omni-tools': {
    remote: 'upstream-omni-tools',
    url: 'https://github.com/iib0011/omni-tools.git',
    branch: 'main',
    prefix: 'vendor/omni-tools',
    license: 'MIT',
  },
  bentopdf: {
    remote: 'upstream-bentopdf',
    url: 'https://github.com/alam00000/bentopdf.git',
    branch: 'main',
    license: 'AGPL-3.0',
  },
};

export const PORTS = [
  {
    upstream: 'omni-tools',
    source: 'vendor/omni-tools/src/pages/tools/image/png/compress-png/service.ts',
    sha256: '06b6e527cde5a0e80391c36a99ae8ad61c2a1abd75c975144f93a0e1667a3b9f',
    reviewedAt: '18e02bac593b7b3d91a8932b5b23d9a409033529',
    portedTo: 'site/src/image-tools/lib/png-quantize.ts',
    what: 'PNG palette compression: colour quantisation, dithering, indexed PNG encoder',
  },
];
