# Photo2Plan

[Explore the apartment](https://arthurgaleev.github.io/experiments/) ·
[Methods](https://arthurgaleev.github.io/experiments/methods/) ·
[Benchmarks](https://arthurgaleev.github.io/experiments/results/)

One example shows how 23 unordered photographs support a proposed floor plan.
Select a photo in the [linked view](https://arthurgaleev.github.io/experiments/linked/)
to see its camera in the 2D drawing and the 3D reconstruction. The proposed
passages and dimensions are estimates. Two photos have no assigned room.
The [walkthrough](https://arthurgaleev.github.io/experiments/walkthrough/)
traces the estimated sightlines through the U-Net and passage selection.

The [3D viewer](https://arthurgaleev.github.io/experiments/scene/) uses WebGL 2.
Its 16 MB model includes photo textures and vertex colours. Selecting **All points**
loads an additional 63 MB of depth samples. To explore offline, run
`python3 -m http.server 8000 --bind 127.0.0.1` in this directory and open
[the local copy](http://127.0.0.1:8000/).

The tables report aggregate results for eight matched homes from ZInD and
Structured3D at four photo budgets. Each dataset has four homes. The apartment
above is a separate illustration. No private benchmark photos, floor plans,
per-home records or agent conversations are included.

## Credits

- [Andon Labs’ Blueprint-Bench example](https://github.com/AndonLabs/Blueprint-Bench-generation/tree/6e9b9a62eeb5dc0a43718045a2b1e79b41725eaa/dataset/example_house) supplies the photographs under
  [Apache 2.0](https://github.com/ArthurGaleev/experiments/blob/main/LICENSE).
  The original 18 images included five collages. We split those by hand into
  ten photos and renamed the 23 resulting files.
- The reconstruction uses [LoopMap](https://arxiv.org/abs/2612.10865).
  Its [research license](https://github.com/facebookresearch/loopmap/blob/c9000a8307def5920f118fdb3dc70438f164d3f6/LICENSE)
  covers the upstream code and weights. This repository contains the rendered
  example and browser assets only.
- The bundled [Three.js modules](https://github.com/ArthurGaleev/experiments/blob/main/web/vendor/three/LICENSE.txt)
  retain their MIT license.
