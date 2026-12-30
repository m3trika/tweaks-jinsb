# Round Icons for jinsb

<img src="icons/com.m3trika.roundicons.png" width="88" alt="Round Icons">

Give Home Screen apps a circular shape and keep badges and names outside the circle. The Dock is optional. Widgets and folder previews keep their normal shape.

## Add the source

In **jinsb → Sources**, tap **+** and paste this address.

```text
https://raw.githubusercontent.com/m3trika/tweaks-jinsb/main/repo.json
```

Open **m3trika → Home Screen → Round Icons** and tap **GET**. Adjust the settings under **Tweaks → Round Icons**.

| Setting | Default | Effect |
| --- | --- | --- |
| Roundness | 100% | A full circle at 100%, original shape at 0% |
| Include Dock | On | Apply the same shape to Dock apps |

Switch the tweak off to remove its masks. It skips artwork with a pre-existing mask. The script runs locally and makes no network requests.

## Compatibility

This release was checked with simulated icon views. Physical iPhone behavior is unverified. If a particular iOS layout exposes no compatible artwork view, the tweak leaves it unchanged.

## Files

- [Editable script](source/tweaks/RoundIcons/tweak.js)
- [Package settings](source/tweaks/RoundIcons/package.json)
- [Catalog with the package SHA-256](repo.json)

To publish a revision, bump the package version, then run these commands from this repository with a local copy of jinsb’s source generator.

```sh
python3 /path/to/jinsb/tools/make_source.py source -o .
node --test tests/*.test.mjs
```
