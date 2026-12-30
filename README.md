# Round Icons for jinsb

<img src="icon.png" width="88" alt="m3trika's GitHub avatar">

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
| Hide Liquid Glass shadow | Off | Hide supported drop shadows on rounded icons |

Switch the tweak off or set roundness to 0% to restore the original appearance. It skips artwork with a pre-existing mask. The script runs locally and makes no network requests.

The shadow switch covers exposed layer shadows and separate shadow views. It leaves highlights, labels and badges intact. Shadows baked into icon images may remain visible. If jinsb closes unexpectedly, shadow overrides expire within a minute of active animation time.

Already using 1.0.0? Refresh **Sources**, choose **UPDATE** for Round Icons, then restart jinsb to load the new script.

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
