# companion-module-datavideo-dvip

Bitfocus Companion module for Datavideo vision mixers (DVIP). See [HELP.md](./companion/HELP.md) and [LICENSE](./LICENSE).

Version 2 is a port of the original module by Rose O to `@companion-module/base` 2.x.
The DVIP specification notes are at https://github.com/BB21B/datavideo-dvip-docs

## Development

    corepack enable
    yarn install
    yarn test      # uses a fake mixer on localhost (ports 5001, 5002 and 5009)
    yarn package   # builds the .tgz which can be imported in Companion
